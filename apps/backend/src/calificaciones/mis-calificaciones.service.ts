import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InstitucionService } from '../institucion/institucion.service.js';
import { fechaHoraVista, textoEnZona, zonaInstitucional } from '../comun/zona-horaria.js';
import { generarReporteFinal } from './reporte-final.js';
import { promedioFinalCurso } from './reglas.js';
import { estadoDeCurso } from '../cursos/estado.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { resumenDeCurso } from '../actividades/vistas.js';

interface FotoPlan {
  categorias?: Array<{ nombre: string; ponderaciones: Array<{ id: string; puntos: string | number; elemento: { tipo: string; id: string; titulo: string } }> }>;
}
interface DetalleResultado {
  elementos?: Array<{ ponderacionId: string; estado: string; nota: string | null; aporte: string | null }>;
}

/**
 * Calificaciones del estudiante (§12.6, §12.7, §8.3). Solo cierres PUBLICADOS y solo el resultado de SU matrícula: la consulta filtra por
 * `matriculaId` de la sesión, así que nunca se leen resultados de otros. Misma regla de matrículas que el resto de «mi curso»: vigente
 * mientras el curso no ha finalizado y finalizada (solo lectura, §8.3) cuando finaliza; la retirada no ve nada (D-268) → `cursos: []`.
 */
@Injectable()
export class MisCalificacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly institucion: InstitucionService,
  ) {}

  /** `matriculaId` limita la lectura a una matrícula propia (la usa el reporte final: mismos números que la pantalla). */
  async listar(usuarioId: string, matriculaId?: string) {
    const matriculas = await this.prisma.matricula.findMany({
      where: { estudianteId: usuarioId, ...(matriculaId && { id: matriculaId }), estado: { in: ['vigente', 'finalizada'] } },
      orderBy: [{ matriculadaEn: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        estado: true,
        convocatoria: {
          select: {
            estado: true,
            curso: { select: { id: true, nombre: true, asignaturas: { orderBy: [{ orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }], select: { id: true, nombre: true } } } },
          },
        },
      },
    });
    const validas = matriculas.filter((m) => m.convocatoria.curso && m.convocatoria.estado !== 'cancelada' && m.estado === matriculasVisibles(estadoDeCurso(m.convocatoria.estado)));
    const cursos = [];
    for (const m of validas) {
      const curso = m.convocatoria.curso!;
      const cierres = await this.prisma.cierreCalificacion.findMany({
        where: { asignaturaId: { in: curso.asignaturas.map((a) => a.id) }, estado: 'publicado' },
        select: { asignaturaId: true, numero: true, publicadoEn: true, notaMinima: true, foto: true, resultados: { where: { matriculaId: m.id }, select: { notaFinal: true, aprobado: true, detalle: true } } },
      });
      const porAsignatura = new Map(cierres.map((c) => [c.asignaturaId, c]));
      const asignaturas = [];
      const pendientes = [];
      for (const a of curso.asignaturas) {
        const c = porAsignatura.get(a.id);
        const r = c?.resultados[0];
        if (!c || !r) {
          pendientes.push({ asignaturaId: a.id, asignatura: a.nombre, estado: 'Pendiente de publicación' });
          continue;
        }
        const ponderaciones = new Map(
          ((c.foto as { plan?: FotoPlan }).plan?.categorias ?? []).flatMap((cat) => cat.ponderaciones.map((p) => [p.id, { categoria: cat.nombre, p }] as const)),
        );
        asignaturas.push({
          asignaturaId: a.id,
          asignatura: a.nombre,
          cierre: { numero: c.numero, publicadoEn: c.publicadoEn },
          notaFinal: r.notaFinal.toFixed(2),
          aprobado: r.aprobado,
          notaMinima: c.notaMinima.toFixed(2),
          detalle: ((r.detalle as DetalleResultado).elementos ?? []).map((e) => {
            const x = ponderaciones.get(e.ponderacionId);
            return {
              titulo: x?.p.elemento.titulo ?? null,
              tipo: x?.p.elemento.tipo ?? null,
              categoria: x?.categoria ?? null,
              puntos: x ? Number(x.p.puntos).toFixed(2) : null,
              nota: e.nota,
              aporte: e.aporte,
            };
          }),
        });
      }
      // D-387, D-418: promedio y resultado del curso solo con todos los cierres publicados.
      const resultado = promedioFinalCurso(
        curso.asignaturas.map((a) => {
          const r = porAsignatura.get(a.id)?.resultados[0];
          return r ? { notaFinal: r.notaFinal, aprobado: r.aprobado } : null;
        }),
      );
      cursos.push({
        ...resumenDeCurso(curso.id, curso.nombre, m.convocatoria.estado),
        matriculaId: m.id,
        soloLectura: m.estado === 'finalizada',
        promedioCurso: resultado.promedio?.toFixed(2) ?? null,
        aprobadoCurso: resultado.aprobado,
        motivo: resultado.motivo,
        asignaturasPublicadas: resultado.publicadas,
        asignaturasTotal: resultado.total,
        reporteFinalDisponible: resultado.promedio !== null,
        asignaturas,
        pendientes,
      });
    }
    return { cursos };
  }

  /**
   * Reporte final en PDF (D-388, D-420): solo del propio estudiante, generado al momento y sin guardarse. Una matrícula ajena, retirada o
   * inexistente es 404; sin todos los cierres publicados, 409 `reporte-no-disponible`.
   */
  async reporteFinal(usuarioId: string, matriculaId: string, ahora: Date = new Date()): Promise<{ contenido: Buffer; nombreArchivo: string }> {
    const { cursos } = await this.listar(usuarioId, matriculaId);
    const vista = cursos[0];
    if (!vista) throw new NotFoundException({ error: 'no-encontrado', mensaje: 'La matrícula no existe.' });
    if (!vista.reporteFinalDisponible || vista.promedioCurso === null || vista.aprobadoCurso === null) {
      throw new ConflictException({ error: 'reporte-no-disponible', mensaje: 'El reporte final estará disponible cuando se publiquen las calificaciones de todas las asignaturas del curso.' });
    }
    const m = await this.prisma.matricula.findUniqueOrThrow({
      where: { id: matriculaId },
      select: {
        estudiante: { select: { nombres: true, apellidos: true, numeroIdentificacion: true } },
        convocatoria: { select: { nombre: true, fechaInicio: true, fechaFin: true, periodo: { select: { nombre: true } }, programa: { select: { nombre: true, facultad: { select: { nombre: true } } } } } },
      },
    });
    const identidad = await this.institucion.identidadParaDocumentos();
    const zona = zonaInstitucional();
    const generadoEn = fechaHoraVista(ahora, zona);
    const [dia, hora] = generadoEn.local.split('T') as [string, string];
    const contenido = await generarReporteFinal(
      {
        facultad: m.convocatoria.programa.facultad.nombre,
        programa: m.convocatoria.programa.nombre,
        periodo: m.convocatoria.periodo.nombre,
        curso: vista.nombre,
        fechaInicio: m.convocatoria.fechaInicio,
        fechaFin: m.convocatoria.fechaFin,
        estudiante: { nombres: m.estudiante.nombres, apellidos: m.estudiante.apellidos, identificacion: m.estudiante.numeroIdentificacion },
        asignaturas: vista.asignaturas.map((a) => ({
          nombre: a.asignatura,
          notaFinal: a.notaFinal,
          aprobado: a.aprobado,
          notaMinima: a.notaMinima,
          cierre: { numero: a.cierre.numero, publicadoEn: a.cierre.publicadoEn },
          detalle: a.detalle,
        })),
        promedio: vista.promedioCurso,
        aprobado: vista.aprobadoCurso,
        generadoEn: textoEnZona(ahora, zona),
        zona,
      },
      identidad,
    );
    return { contenido, nombreArchivo: `reporte-final-${dia.replaceAll('-', '')}-${hora.replace(':', '')}.pdf` };
  }
}
