import type { Prisma } from '../generated/prisma/client.js';
import type { RecursoConPrograma } from './catalogo.js';

/** Cliente de Prisma o de una transacción: el programa se busca en la misma transacción que el cambio. */
export type ClienteLectura = Prisma.TransactionClient;

type Resolutor = (c: ClienteLectura, id: string) => Promise<string | null>;

// Rutas de selección hasta el programa (convocatoria.programaId).
const conv = { select: { programaId: true } } as const;
const curso = { select: { convocatoria: conv } } as const;
const asig = { select: { curso } } as const;

/**
 * Programa de cada recurso con ámbito de programa (D-327). `Record<RecursoConPrograma, …>` obliga a decidir
 * cómo se resuelve un recurso nuevo. Si el recurso ya no existe (se borró en la misma operación), devuelve
 * `null`: quien audita debe pasar `programaId` antes de borrar.
 */
export const RESOLUTORES_PROGRAMA: Record<RecursoConPrograma, Resolutor> = {
  programa: async (c, id) => (await c.programa.findUnique({ where: { id }, select: { id: true } }))?.id ?? null,
  asignacion_coordinador: async (c, id) => (await c.asignacionCoordinador.findUnique({ where: { id }, select: { programaId: true } }))?.programaId ?? null,
  convocatoria: async (c, id) => (await c.convocatoria.findUnique({ where: { id }, select: { programaId: true } }))?.programaId ?? null,
  postulacion: async (c, id) => (await c.postulacion.findUnique({ where: { id }, select: { convocatoria: conv } }))?.convocatoria.programaId ?? null,
  oferta_vacante: async (c, id) => {
    const o = await c.ofertaVacante.findUnique({ where: { id }, select: { convocatoriaId: true } });
    return o ? ((await c.convocatoria.findUnique({ where: { id: o.convocatoriaId }, select: { programaId: true } }))?.programaId ?? null) : null;
  },
  matricula: async (c, id) => (await c.matricula.findUnique({ where: { id }, select: { convocatoria: conv } }))?.convocatoria.programaId ?? null,
  curso: async (c, id) => (await c.curso.findUnique({ where: { id }, select: { convocatoria: conv } }))?.convocatoria.programaId ?? null,
  modulo: async (c, id) => (await c.moduloCurso.findUnique({ where: { id }, select: { curso } }))?.curso.convocatoria.programaId ?? null,
  asignatura: async (c, id) => (await c.asignatura.findUnique({ where: { id }, select: { curso } }))?.curso.convocatoria.programaId ?? null,
  asignacion_tutor: async (c, id) => (await c.asignacionTutor.findUnique({ where: { id }, select: { curso } }))?.curso.convocatoria.programaId ?? null,
  actividad: async (c, id) => (await c.actividad.findUnique({ where: { id }, select: { asignatura: asig } }))?.asignatura.curso.convocatoria.programaId ?? null,
  intento_entrega: async (c, id) =>
    (await c.intentoEntrega.findUnique({ where: { id }, select: { entrega: { select: { actividad: { select: { asignatura: asig } } } } } }))?.entrega.actividad.asignatura.curso.convocatoria.programaId ?? null,
  calificacion: async (c, id) =>
    (await c.calificacion.findUnique({ where: { id }, select: { entrega: { select: { actividad: { select: { asignatura: asig } } } } } }))?.entrega.actividad.asignatura.curso.convocatoria.programaId ?? null,
  solicitud_plazo: async (c, id) => {
    const s = await c.solicitudPlazo.findUnique({
      where: { id },
      select: { actividad: { select: { asignatura: asig } }, evaluacion: { select: { asignatura: asig } } },
    });
    const asignatura = s?.actividad?.asignatura ?? s?.evaluacion?.asignatura;
    return asignatura?.curso.convocatoria.programaId ?? null;
  },
  evaluacion: async (c, id) => (await c.evaluacion.findUnique({ where: { id }, select: { asignatura: asig } }))?.asignatura.curso.convocatoria.programaId ?? null,
  intento_evaluacion: async (c, id) =>
    (await c.intentoEvaluacion.findUnique({ where: { id }, select: { evaluacion: { select: { asignatura: asig } } } }))?.evaluacion.asignatura.curso.convocatoria.programaId ?? null,
  pregunta_intento: async (c, id) =>
    (await c.preguntaIntento.findUnique({ where: { id }, select: { intento: { select: { evaluacion: { select: { asignatura: asig } } } } } }))?.intento.evaluacion.asignatura.curso.convocatoria.programaId ?? null,
  calificacion_evaluacion: async (c, id) =>
    (await c.calificacionEvaluacion.findUnique({ where: { id }, select: { evaluacion: { select: { asignatura: asig } } } }))?.evaluacion.asignatura.curso.convocatoria.programaId ?? null,
  tema_pregunta: async (c, id) => (await c.temaPregunta.findUnique({ where: { id }, select: { asignatura: asig } }))?.asignatura.curso.convocatoria.programaId ?? null,
  pregunta: async (c, id) => (await c.pregunta.findUnique({ where: { id }, select: { asignatura: asig } }))?.asignatura.curso.convocatoria.programaId ?? null,
  conjunto_grupos: async (c, id) => (await c.conjuntoGrupos.findUnique({ where: { id }, select: { asignatura: asig } }))?.asignatura.curso.convocatoria.programaId ?? null,
  grupo: async (c, id) =>
    (await c.grupo.findUnique({ where: { id }, select: { conjunto: { select: { asignatura: asig } } } }))?.conjunto.asignatura.curso.convocatoria.programaId ?? null,
  pertenencia_grupo: async (c, id) =>
    (await c.pertenenciaGrupo.findUnique({ where: { id }, select: { conjunto: { select: { asignatura: asig } } } }))?.conjunto.asignatura.curso.convocatoria.programaId ?? null,
  registro_seguimiento: async (c, id) => (await c.registroSeguimiento.findUnique({ where: { id }, select: { curso } }))?.curso.convocatoria.programaId ?? null,
  compromiso: async (c, id) => (await c.compromiso.findUnique({ where: { id }, select: { matricula: { select: { convocatoria: conv } } } }))?.matricula.convocatoria.programaId ?? null,
  plan_calificacion: async (c, id) => (await c.planCalificacion.findUnique({ where: { id }, select: { asignatura: asig } }))?.asignatura.curso.convocatoria.programaId ?? null,
  ponderacion: async (c, id) =>
    (await c.ponderacion.findUnique({ where: { id }, select: { plan: { select: { asignatura: asig } } } }))?.plan.asignatura.curso.convocatoria.programaId ?? null,
  cierre_calificacion: async (c, id) => (await c.cierreCalificacion.findUnique({ where: { id }, select: { asignatura: asig } }))?.asignatura.curso.convocatoria.programaId ?? null,
};
