import { Injectable } from '@nestjs/common';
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
  constructor(private readonly prisma: PrismaService) {}

  async listar(usuarioId: string) {
    const matriculas = await this.prisma.matricula.findMany({
      where: { estudianteId: usuarioId, estado: { in: ['vigente', 'finalizada'] } },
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
      cursos.push({
        ...resumenDeCurso(curso.id, curso.nombre, m.convocatoria.estado),
        matriculaId: m.id,
        soloLectura: m.estado === 'finalizada',
        // P2: no hay promedio final del curso mientras la institución no lo defina.
        promedioCurso: null,
        motivo: 'pendiente-definicion-institucional',
        asignaturas,
        pendientes,
      });
    }
    return { cursos };
  }
}
