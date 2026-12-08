import { Injectable } from '@nestjs/common';
import { concesionesDeEvaluaciones } from '../actividades/plazos.js';
import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import { resumenDeCurso, type CursoResumenActividades } from '../actividades/vistas.js';
import { NOTA_MINIMA_APROBACION } from '../comun/calificacion.js';
import { estadoDeCurso } from '../cursos/estado.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { noEncontrado } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EvaluacionesService, type QuienConsulta } from './evaluaciones.service.js';
import { disponibilidadEvaluacion, ranking, resumirPregunta, type ConteoDePregunta, type DisponibilidadEvaluacion, type TipoPregunta } from './reglas.js';

/** Los espacios que quita String.prototype.trim (la «respuesta vacía» de reglas.ts y de la base deben coincidir). */
const ESPACIOS_JS = String.raw`[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]`;

/**
 * Estadísticas de una evaluación (§11.14, D-239…D-244). SOLO LECTURA y solo para el tutor con alcance y la administración (D-204,
 * D-242): el estudiante no tiene ruta. Consultar no se audita (exportar sí, cuando exista, D-243). Las cifras salen de la base con
 * agregados; las reglas (clasificación, tasas, orden) viven en `reglas.ts`.
 */

export interface ResumenEstadisticasVista {
  /** Sobre la calificación de cada estudiante (el intento que cuenta) con «No rendida» como 0 (D-239). Nulo sin calificaciones. */
  promedio: number | null;
  notaMaxima: number | null;
  notaMinima: number | null;
  /** Nota ≥ la mínima de aprobación (70, D-015). */
  aprobados: number;
  /** Calificaciones por debajo de la mínima, incluidas las «No rendida». */
  noAprobados: number;
  /** De ellas, las marcadas «No rendida» (informadas aparte, D-239). */
  noRendidas: number;
  /** Estudiantes con calificación (aprobados + no aprobados). */
  calificadas: number;
  /** Estudiantes esperados que aún no tienen calificación. */
  sinCalificacion: number;
  /**
   * Antes de que el tutor publique las calificaciones las cifras son provisionales (D-239, D-242), y también mientras algún estudiante
   * conserve un cierre efectivo futuro. Una evaluación invalidada ya no cambia (solo lectura): no es provisional.
   */
  provisional: boolean;
  /** Estudiantes del curso (matrículas visibles, sin las retiradas). */
  esperados: number;
  notaMinimaAprobacion: number;
}

export interface PreguntaEstadisticaVista extends ConteoDePregunta {
  preguntaId: string;
  version: number;
  /** Enunciado recortado a 140 caracteres. */
  enunciado: string;
  tipo: TipoPregunta;
  origen: 'fija' | 'grupo';
  /** Solo en las que vienen de un grupo al azar. */
  grupo: { nombre: string | null; orden: number } | null;
  puntosPosibles: number;
}

export interface EstadisticasEvaluacionVista {
  evaluacion: { id: string; titulo: string; disponibilidad: DisponibilidadEvaluacion; calificacionesPublicadas: boolean; /** D-250: marca de evaluación invalidada (la fase D no recalcula promedios, §12). */ invalidada: { en: FechaHoraVista; motivo: string } | null; asignatura: { id: string; nombre: string }; curso: CursoResumenActividades };
  resumen: ResumenEstadisticasVista;
  /** Todas las preguntas de la evaluación por posición (las de un grupo, tras él), también las que ningún intento llegó a recibir. */
  preguntas: PreguntaEstadisticaVista[];
  /** Hasta 5 con mayor tasa de error (incorrectas + sin responder sobre las evaluadas), D-241. */
  masErrores: PreguntaEstadisticaVista[];
  /** Hasta 5 con mayor tasa de acierto, D-241. */
  masAciertos: PreguntaEstadisticaVista[];
}

const LARGO_ENUNCIADO = 140;
const recortar = (t: string): string => {
  const limpio = t.replace(/\s+/g, ' ').trim();
  const letras = Array.from(limpio);
  return letras.length <= LARGO_ENUNCIADO ? limpio : `${letras.slice(0, LARGO_ENUNCIADO - 1).join('')}…`;
};

interface FilaResumen { calificadas: number; no_rendidas: number; aprobados: number; promedio: number | null; maxima: number | null; minima: number | null }

/** Provisional: sin publicar o con un cierre efectivo futuro; una evaluación invalidada ya no cambia (D-239, D-242). */
const esProvisional = (e: { invalidadaEn: Date | null; calificacionesPublicadasEn: Date | null }, mayorCierre: Date, ahora: Date): boolean =>
  e.invalidadaEn === null && (e.calificacionesPublicadasEn === null || mayorCierre.getTime() > ahora.getTime());

/** Resumen sin esperados ni preguntas, para el reporte de evaluaciones (se calcula por lotes, con las reglas de `deEvaluacion`). */
export interface ResumenLoteVista { promedio: number | null; notaMaxima: number | null; notaMinima: number | null; aprobados: number; noAprobados: number; noRendidas: number; provisional: boolean }

@Injectable()
export class EstadisticasEvaluacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly evaluaciones: EvaluacionesService,
  ) {}

  /**
   * La calificación de cada estudiante (matrículas sin retirar, la visible de cada evaluación), «No rendida» con su 0 (D-239), agrupada por
   * evaluación en una sola consulta. `visibles[i]` es la matrícula visible de `evaluacionIds[i]`.
   */
  private async filasResumen(evaluacionIds: string[], visibles: string[]): Promise<Map<string, FilaResumen>> {
    const filas = await this.prisma.$queryRaw<(FilaResumen & { evaluacion_id: string })[]>`
        SELECT c.evaluacion_id::text AS evaluacion_id,
               count(*)::int AS calificadas,
               (count(*) FILTER (WHERE c.no_rendida))::int AS no_rendidas,
               (count(*) FILTER (WHERE c.nota >= ${NOTA_MINIMA_APROBACION}::numeric))::int AS aprobados,
               round(avg(c.nota), 2)::float8 AS promedio,
               max(c.nota)::float8 AS maxima,
               min(c.nota)::float8 AS minima
        FROM calificaciones_evaluacion c
        JOIN matriculas m ON m.id = c.matricula_id
        JOIN unnest(${evaluacionIds}::text[], ${visibles}::text[]) AS v(evaluacion_id, visible) ON v.evaluacion_id = c.evaluacion_id::text
        WHERE m.estado::text = v.visible
        GROUP BY c.evaluacion_id`;
    return new Map(filas.map((f) => [f.evaluacion_id, f]));
  }

  /** Resúmenes de varias evaluaciones sin comprobar acceso (el reporte ya filtra por alcance). Mismas cifras que `deEvaluacion().resumen`. */
  async resumenesDeEvaluaciones(evaluacionIds: string[], ahora: Date = new Date()): Promise<Map<string, ResumenLoteVista>> {
    const resultado = new Map<string, ResumenLoteVista>();
    if (!evaluacionIds.length) return resultado;
    const evaluaciones = await this.prisma.evaluacion.findMany({
      where: { id: { in: evaluacionIds } },
      select: { id: true, cierreVigente: true, calificacionesPublicadasEn: true, invalidadaEn: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true } } } } } } },
    });
    const visibles = evaluaciones.map((e) => matriculasVisibles(estadoDeCurso(e.asignatura.curso.convocatoria.estado)));
    const [filas, concesiones] = await Promise.all([this.filasResumen(evaluaciones.map((e) => e.id), visibles), concesionesDeEvaluaciones(this.prisma, evaluaciones.map((e) => e.id))]);
    for (const e of evaluaciones) {
      const fila = filas.get(e.id);
      const mayorCierre = (concesiones.get(e.id) ?? []).reduce((mayor, c) => (c.nuevaFecha && c.nuevaFecha.getTime() > mayor.getTime() ? c.nuevaFecha : mayor), e.cierreVigente);
      const calificadas = fila?.calificadas ?? 0;
      const aprobados = fila?.aprobados ?? 0;
      resultado.set(e.id, {
        promedio: fila?.promedio ?? null,
        notaMaxima: fila?.maxima ?? null,
        notaMinima: fila?.minima ?? null,
        aprobados,
        noAprobados: calificadas - aprobados,
        noRendidas: fila?.no_rendidas ?? 0,
        provisional: esProvisional(e, mayorCierre, ahora),
      });
    }
    return resultado;
  }

  async deEvaluacion(quien: QuienConsulta, evaluacionId: string, ahora: Date = new Date()): Promise<EstadisticasEvaluacionVista> {
    await this.evaluaciones.exigirAcceso(quien, evaluacionId);
    const e = await this.prisma.evaluacion.findUnique({
      where: { id: evaluacionId },
      select: {
        id: true,
        titulo: true,
        estado: true,
        fechaApertura: true,
        cierreVigente: true,
        calificacionesPublicadasEn: true,
        invalidadaEn: true,
        motivoInvalidacion: true,
        asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true } } } } } },
        preguntas: {
          where: { grupoId: null },
          orderBy: { orden: 'asc' },
          select: { preguntaId: true, versionPreguntaId: true, orden: true, puntos: true, versionPregunta: { select: { numero: true, enunciado: true, tipo: true } } },
        },
        grupos: {
          orderBy: { orden: 'asc' },
          select: {
            orden: true,
            nombre: true,
            puntos: true,
            preguntas: { orderBy: { id: 'asc' }, select: { preguntaId: true, versionPreguntaId: true, versionPregunta: { select: { numero: true, enunciado: true, tipo: true } } } },
          },
        },
      },
    });
    if (!e) throw noEncontrado('La evaluación no existe.');
    const conv = e.asignatura.curso.convocatoria;
    const visible = matriculasVisibles(estadoDeCurso(conv.estado));

    const [esperados, filas, conteos] = await Promise.all([
      this.prisma.matricula.count({ where: { convocatoriaId: conv.id, estado: visible } }),
      this.filasResumen([evaluacionId], [visible]),
      // Por pregunta: intentos FINALIZADOS de matrículas sin retirar (D-240), con los puntos efectivos (la revisión manual manda sobre la
      // automática, D-194, D-199). Se agrupa por lo que decide la clasificación y las reglas puras cuentan.
      this.prisma.$queryRaw<{ version_id: string; posibles: number; respondida: boolean; efectivo: number | null; cuantas: number }[]>`
        SELECT pi.version_pregunta_id AS version_id,
               pi.puntos::float8 AS posibles,
               (CASE WHEN vp.tipo::text IN ('respuesta_corta', 'respuesta_larga')
                     THEN coalesce(regexp_replace(ri.texto, ${ESPACIOS_JS}::text, '', 'g') <> '', false) OR EXISTS (SELECT 1 FROM archivos_respuesta ar WHERE ar.respuesta_intento_id = ri.id AND ar.vigente)
                     ELSE coalesce(cardinality(ri.opciones_elegidas), 0) > 0 END) AS respondida,
               coalesce(pp.puntos, ri.puntos_obtenidos)::float8 AS efectivo,
               count(*)::int AS cuantas
        FROM preguntas_intento pi
        JOIN intentos_evaluacion i ON i.id = pi.intento_id
        JOIN matriculas m ON m.id = i.matricula_id
        JOIN versiones_pregunta vp ON vp.id = pi.version_pregunta_id
        LEFT JOIN respuestas_intento ri ON ri.pregunta_intento_id = pi.id
        LEFT JOIN puntuaciones_pregunta pp ON pp.pregunta_intento_id = pi.id
        WHERE i.evaluacion_id = ${evaluacionId} AND i.estado::text = 'finalizado' AND m.estado::text = ${visible}
        GROUP BY 1, 2, 3, 4`,
    ]);

    const concesiones = (await concesionesDeEvaluaciones(this.prisma, [evaluacionId])).get(evaluacionId) ?? [];
    const mayorCierre = concesiones.reduce((mayor, c) => (c.nuevaFecha && c.nuevaFecha.getTime() > mayor.getTime() ? c.nuevaFecha : mayor), e.cierreVigente);
    const fila = filas.get(evaluacionId);
    const calificadas = fila?.calificadas ?? 0;
    const aprobados = fila?.aprobados ?? 0;
    const resumen: ResumenEstadisticasVista = {
      promedio: fila?.promedio ?? null,
      notaMaxima: fila?.maxima ?? null,
      notaMinima: fila?.minima ?? null,
      aprobados,
      noAprobados: calificadas - aprobados,
      noRendidas: fila?.no_rendidas ?? 0,
      calificadas,
      sinCalificacion: Math.max(esperados - calificadas, 0),
      provisional: esProvisional(e, mayorCierre, ahora),
      esperados,
      notaMinimaAprobacion: NOTA_MINIMA_APROBACION,
    };

    const deVersion = (versionId: string) => conteos.filter((c) => c.version_id === versionId).map((c) => ({ respondida: c.respondida, efectivo: c.efectivo, posibles: c.posibles, cuantas: c.cuantas }));
    const base = (p: { preguntaId: string; versionPreguntaId: string; versionPregunta: { numero: number; enunciado: string; tipo: TipoPregunta } }, puntosPosibles: number, grupo: { nombre: string | null; orden: number } | null): PreguntaEstadisticaVista => ({
      preguntaId: p.preguntaId,
      version: p.versionPregunta.numero,
      enunciado: recortar(p.versionPregunta.enunciado),
      tipo: p.versionPregunta.tipo,
      origen: grupo ? 'grupo' : 'fija',
      grupo,
      puntosPosibles,
      ...resumirPregunta(deVersion(p.versionPreguntaId)),
    });
    const elementos = [
      ...e.preguntas.map((p) => ({ orden: p.orden!, preguntas: [base(p, Number(p.puntos), null)] })),
      ...e.grupos.map((g) => ({ orden: g.orden, preguntas: g.preguntas.map((p) => base(p, Number(g.puntos), { nombre: g.nombre, orden: g.orden })) })),
    ].sort((a, b) => a.orden - b.orden);
    const preguntas = elementos.flatMap((x) => x.preguntas);

    return {
      evaluacion: {
        id: e.id,
        titulo: e.titulo,
        // Con el mayor cierre efectivo: «cerrada» solo cuando nadie puede rendir ya.
        disponibilidad: disponibilidadEvaluacion({ estado: e.estado, fechaApertura: e.fechaApertura, cierreVigente: mayorCierre }, ahora),
        calificacionesPublicadas: e.calificacionesPublicadasEn !== null,
        invalidada: e.invalidadaEn ? { en: fechaHoraVista(e.invalidadaEn), motivo: e.motivoInvalidacion! } : null,
        asignatura: { id: e.asignatura.id, nombre: e.asignatura.nombre },
        curso: resumenDeCurso(e.asignatura.curso.id, e.asignatura.curso.nombre, conv.estado),
      },
      resumen,
      preguntas,
      masErrores: ranking(preguntas, 'errores'),
      masAciertos: ranking(preguntas, 'aciertos'),
    };
  }
}
