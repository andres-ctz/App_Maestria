import type { CanalNotificacion, CategoriaNotificacion, TipoNotificacion } from '../generated/prisma/client.js';
import { estadoDeCurso, matriculasVisibles } from '../cursos/estado.js';
import type { PrismaService } from '../prisma/prisma.service.js';

/** Las 14 categorías de §14.2. */
export const CATEGORIAS: readonly CategoriaNotificacion[] = [
  'postulaciones_nuevas',
  'documentos_pendientes',
  'solicitudes_correccion',
  'cambios_estado_postulacion',
  'admisiones',
  'matriculas',
  'vencimientos',
  'actividades_nuevas',
  'entregas_pendientes',
  'calificaciones',
  'publicacion_resultados',
  'seguimiento_academico',
  'compromisos',
  'eventos_relevantes_curso',
];

/** Nombre de cada categoría para las pantallas de preferencias y configuración (§14.2). */
export const ETIQUETAS_CATEGORIA: Record<CategoriaNotificacion, string> = {
  postulaciones_nuevas: 'Postulaciones nuevas',
  documentos_pendientes: 'Documentos pendientes',
  solicitudes_correccion: 'Solicitudes de corrección',
  cambios_estado_postulacion: 'Cambios de estado de la postulación',
  admisiones: 'Admisiones',
  matriculas: 'Matrículas',
  vencimientos: 'Vencimientos',
  actividades_nuevas: 'Actividades nuevas',
  entregas_pendientes: 'Entregas pendientes',
  calificaciones: 'Calificaciones',
  publicacion_resultados: 'Publicación de resultados',
  seguimiento_academico: 'Seguimiento académico',
  compromisos: 'Compromisos',
  eventos_relevantes_curso: 'Eventos relevantes del curso',
};

/** Lo que el catálogo necesita leer para resolver destinatarios (la sesión de Prisma o la de una transacción). */
export type ClienteLectura = Pick<
  PrismaService,
  | 'actividad'
  | 'asignacionCoordinador'
  | 'asignacionTutor'
  | 'calificacion'
  | 'calificacionEvaluacion'
  | 'cierreCalificacion'
  | 'compromiso'
  | 'evaluacion'
  | 'integranteCalificacion'
  | 'matricula'
  | 'pertenenciaGrupo'
  | 'postulacion'
  | 'registroSeguimiento'
  | 'resultadoCierre'
>;

export type DatosEvento = Record<string, unknown>;

export interface DefinicionTipo {
  categoria: CategoriaNotificacion;
  canales: readonly CanalNotificacion[];
  /** Un tipo inactivo está declarado pero no genera notificaciones (decisión pendiente). */
  activo: boolean;
  /** Plantillas genéricas, sin datos sensibles (D-297): ni notas, ni motivos, ni contenido de mensajes. */
  titulo: string;
  cuerpo: string;
  /** Cuerpo que depende de los datos del evento (D-426); sin él se usa `cuerpo`. Sigue siendo genérico, sin datos sensibles. */
  cuerpoDe?: (datos: DatosEvento) => string;
  /** Ruta interna de la lista cerrada de `ENLACES`; `null` si el aviso no lleva enlace. */
  enlace: (datos: DatosEvento) => string | null;
  /** Personas a notificar, con el alcance vigente al procesar el evento (D-305). */
  destinatarios: (cliente: ClienteLectura, datos: DatosEvento) => Promise<string[]>;
  /**
   * Publicación programada: instante desde el que el aviso puede salir. Mientras sea futuro, el evento queda pendiente (sin sumar intento).
   * `null` si no hay espera (ya visible, o el recurso ya no está publicado: entonces `destinatarios` lo descarta).
   */
  listoEn?: (cliente: ClienteLectura, datos: DatosEvento) => Promise<Date | null>;
}

/** Una ruta interna: empieza por «/», no por «//» ni contiene barras invertidas, esquemas, espacios o caracteres de control. */
export function esEnlaceInterno(enlace: string): boolean {
  return /^\/(?!\/)[^\\\s:\u0000-\u001f\u007f]*$/.test(enlace) && !enlace.includes('..');
}

/** Lista cerrada de rutas a las que puede apuntar una notificación. Solo se compone con identificadores. */
export const ENLACES = {
  evaluacionEstudiante: (evaluacionId: string) => `/estudiante/evaluaciones/${encodeURIComponent(evaluacionId)}`,
  postulaciones: () => '/postulante/postulaciones',
  revisionPostulaciones: () => '/postulaciones',
  miCurso: () => '/estudiante',
  actividadEstudiante: (actividadId: string) => `/estudiante/actividades/${encodeURIComponent(actividadId)}`,
  calificacionesEstudiante: () => '/estudiante/calificaciones',
  porRevisar: () => '/tutor/por-revisar',
  misCursosTutor: () => '/tutor/cursos',
  seguimientoDelEstudiante: (matriculaId: string) => `/tutor/estudiantes/${encodeURIComponent(matriculaId)}`,
  seguimientoGestion: () => '/estudiantes',
} as const;

/** Devuelve el enlace si es una ruta interna válida; si no, lanza (nunca se guarda un enlace externo). */
export function enlaceSeguro(enlace: string | null): string | null {
  if (enlace === null) return null;
  if (!esEnlaceInterno(enlace)) throw new Error('Enlace de notificación no permitido.');
  return enlace;
}

/**
 * Precedencia (§14.4): la institución manda; la preferencia personal solo puede desactivar. Sin fila de configuración o
 * de preferencia, el valor es «activo» (D-291).
 */
export function debeNotificar(institucion: boolean | undefined, preferencia: boolean | undefined): boolean {
  return (institucion ?? true) && (preferencia ?? true);
}

/** Tipo declarado cuyo evento todavía no está enganchado: no tiene destinatarios hasta entonces. */
const sinDestinatarios = async (): Promise<string[]> => [];
const sinEnlace = (): string | null => null;
const INTERNA: readonly CanalNotificacion[] = ['interna'];
const INTERNA_Y_CORREO: readonly CanalNotificacion[] = ['interna', 'correo'];

function declarado(categoria: CategoriaNotificacion, titulo: string, cuerpo: string, canales: readonly CanalNotificacion[] = INTERNA_Y_CORREO): DefinicionTipo {
  return { categoria, canales, activo: true, titulo, cuerpo, enlace: sinEnlace, destinatarios: sinDestinatarios };
}

/** Estudiantes con matrícula visible en el curso de la evaluación (las mismas que ven la invalidación), sin retirados ni otros cursos. */
async function estudiantesDeLaEvaluacion(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const evaluacionId = typeof datos.evaluacionId === 'string' ? datos.evaluacionId : null;
  if (!evaluacionId) return [];
  const e = await cliente.evaluacion.findUnique({ where: { id: evaluacionId }, select: { asignatura: { select: { curso: { select: { convocatoria: { select: { id: true, estado: true } } } } } } } });
  const convocatoria = e?.asignatura.curso.convocatoria;
  if (!convocatoria) return [];
  const filas = await cliente.matricula.findMany({
    where: { convocatoriaId: convocatoria.id, estado: matriculasVisibles(estadoDeCurso(convocatoria.estado)) },
    select: { estudianteId: true },
  });
  return [...new Set(filas.map((f) => f.estudianteId))];
}

/** La persona que postuló: recibe el aviso de una decisión u oferta de admisión (D-293). */
async function postulanteDeLaPostulacion(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const postulacionId = typeof datos.postulacionId === 'string' ? datos.postulacionId : null;
  if (!postulacionId) return [];
  const p = await cliente.postulacion.findUnique({ where: { id: postulacionId }, select: { postulanteId: true } });
  return p ? [p.postulanteId] : [];
}

/** Coordinadores con asignación vigente en el programa de la postulación (D-294); el administrador no recibe este aviso. */
async function coordinadoresDelPrograma(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const postulacionId = typeof datos.postulacionId === 'string' ? datos.postulacionId : null;
  if (!postulacionId) return [];
  const p = await cliente.postulacion.findUnique({ where: { id: postulacionId }, select: { convocatoria: { select: { programaId: true } } } });
  if (!p) return [];
  const filas = await cliente.asignacionCoordinador.findMany({ where: { programaId: p.convocatoria.programaId, estado: 'activa' }, select: { coordinadorId: true } });
  return [...new Set(filas.map((f) => f.coordinadorId))];
}

/** La persona matriculada, mientras la matrícula siga vigente. */
async function estudianteDeLaMatricula(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const matriculaId = typeof datos.matriculaId === 'string' ? datos.matriculaId : null;
  if (!matriculaId) return [];
  const m = await cliente.matricula.findFirst({ where: { id: matriculaId, estado: 'vigente' }, select: { estudianteId: true } });
  return m ? [m.estudianteId] : [];
}

type Visibles = 'vigente' | 'finalizada';

const texto = (valor: unknown): string | null => (typeof valor === 'string' && valor ? valor : null);

/** Asignatura y curso a los que pertenece la actividad o la evaluación del evento (según traiga `actividadId` o `evaluacionId`). */
async function asignaturaDelEvento(cliente: ClienteLectura, datos: DatosEvento) {
  const seleccion = { asignatura: { select: { id: true, cursoId: true, curso: { select: { convocatoria: { select: { id: true, estado: true } } } } } } } as const;
  const actividadId = texto(datos.actividadId);
  const evaluacionId = texto(datos.evaluacionId);
  const fila = actividadId
    ? await cliente.actividad.findUnique({ where: { id: actividadId }, select: seleccion })
    : evaluacionId
      ? await cliente.evaluacion.findUnique({ where: { id: evaluacionId }, select: seleccion })
      : null;
  if (!fila) return null;
  const { asignatura } = fila;
  return { asignaturaId: asignatura.id, cursoId: asignatura.cursoId, convocatoriaId: asignatura.curso.convocatoria.id, estado: asignatura.curso.convocatoria.estado };
}

const visiblesDe = (estadoConvocatoria: Parameters<typeof estadoDeCurso>[0]): Visibles => matriculasVisibles(estadoDeCurso(estadoConvocatoria));

/** Actividad publicada: estudiantes con matrícula visible del curso; si es grupal, solo quienes están hoy en un grupo del conjunto (sin grupos archivados). */
async function estudiantesDeLaActividad(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const actividadId = texto(datos.actividadId);
  if (!actividadId) return [];
  const a = await cliente.actividad.findUnique({ where: { id: actividadId }, select: { estado: true, fechaPublicacion: true, modalidad: true, conjuntoId: true } });
  const contexto = await asignaturaDelEvento(cliente, datos);
  if (!a || a.estado !== 'publicada' || a.fechaPublicacion.getTime() > Date.now() || !contexto) return [];
  const estado = visiblesDe(contexto.estado);
  if (a.modalidad === 'grupal') {
    if (!a.conjuntoId) return [];
    const filas = await cliente.pertenenciaGrupo.findMany({ where: { conjuntoId: a.conjuntoId, fechaFin: null, grupo: { archivadoEn: null }, matricula: { convocatoriaId: contexto.convocatoriaId, estado } }, select: { estudianteId: true } });
    return [...new Set(filas.map((f) => f.estudianteId))];
  }
  const filas = await cliente.matricula.findMany({ where: { convocatoriaId: contexto.convocatoriaId, estado }, select: { estudianteId: true } });
  return [...new Set(filas.map((f) => f.estudianteId))];
}

/** Tutores con asignación activa que alcanza la asignatura (la del curso completo o la propia); un curso cancelado no da alcance (D-295). */
async function tutoresDeLaAsignatura(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const contexto = await asignaturaDelEvento(cliente, datos);
  if (!contexto || contexto.estado === 'cancelada') return [];
  const filas = await cliente.asignacionTutor.findMany({
    where: { cursoId: contexto.cursoId, estado: 'activa', OR: [{ asignaturaId: null }, { asignaturaId: contexto.asignaturaId }] },
    select: { tutorId: true },
  });
  return [...new Set(filas.map((f) => f.tutorId))];
}

/** Evaluación nueva: como la invalidación, pero solo si ya es visible (publicada y con la fecha de publicación cumplida); si se retiró antes, no avisa. */
async function estudiantesDeLaEvaluacionPublicada(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const evaluacionId = texto(datos.evaluacionId);
  if (!evaluacionId) return [];
  const e = await cliente.evaluacion.findUnique({ where: { id: evaluacionId }, select: { estado: true, fechaPublicacion: true } });
  return e?.estado === 'publicada' && e.fechaPublicacion.getTime() <= Date.now() ? estudiantesDeLaEvaluacion(cliente, datos) : [];
}

/** Publicada pero con la fecha de publicación en el futuro: el aviso espera a que sea visible. Retirada o ya visible: sin espera. */
async function fechaDePublicacionPendiente(cliente: ClienteLectura, datos: DatosEvento): Promise<Date | null> {
  const actividadId = texto(datos.actividadId);
  const evaluacionId = texto(datos.evaluacionId);
  const fila = actividadId
    ? await cliente.actividad.findUnique({ where: { id: actividadId }, select: { estado: true, fechaPublicacion: true } })
    : evaluacionId
      ? await cliente.evaluacion.findUnique({ where: { id: evaluacionId }, select: { estado: true, fechaPublicacion: true } })
      : null;
  return fila?.estado === 'publicada' && fila.fechaPublicacion.getTime() > Date.now() ? fila.fechaPublicacion : null;
}

/** Estudiantes con nota publicada en la actividad o la evaluación (D-299), con matrícula visible. */
async function estudiantesConNotaPublicada(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const actividadId = texto(datos.actividadId);
  const evaluacionId = texto(datos.evaluacionId);
  const contexto = await asignaturaDelEvento(cliente, datos);
  if (!contexto) return [];
  const estado = visiblesDe(contexto.estado);
  if (actividadId) {
    const a = await cliente.actividad.findUnique({ where: { id: actividadId }, select: { calificacionesPublicadasEn: true } });
    if (!a?.calificacionesPublicadasEn) return [];
    const filas = await cliente.integranteCalificacion.findMany({ where: { calificacion: { entrega: { actividadId } }, matricula: { estado } }, select: { matricula: { select: { estudianteId: true } } } });
    return [...new Set(filas.map((f) => f.matricula.estudianteId))];
  }
  if (!evaluacionId) return [];
  const e = await cliente.evaluacion.findUnique({ where: { id: evaluacionId }, select: { calificacionesPublicadasEn: true } });
  if (!e?.calificacionesPublicadasEn) return [];
  const filas = await cliente.calificacionEvaluacion.findMany({ where: { evaluacionId, matricula: { estado } }, select: { matricula: { select: { estudianteId: true } } } });
  return [...new Set(filas.map((f) => f.matricula.estudianteId))];
}

/** Nota puesta o cambiada después de publicar: solo quien la recibe (en una grupal con ajuste, solo ese integrante). Antes de publicar no avisa. */
async function estudiantesDeLaNotaCambiada(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const calificacionId = texto(datos.calificacionId);
  const calificacionEvaluacionId = texto(datos.calificacionEvaluacionId);
  if (calificacionId) {
    const c = await cliente.calificacion.findUnique({
      where: { id: calificacionId },
      select: { entrega: { select: { actividad: { select: { calificacionesPublicadasEn: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true } } } } } } } } } } },
    });
    const actividad = c?.entrega.actividad;
    if (!actividad?.calificacionesPublicadasEn) return [];
    const matriculaId = texto(datos.matriculaId);
    const filas = await cliente.integranteCalificacion.findMany({
      where: { calificacionId, ...(matriculaId ? { matriculaId } : {}), matricula: { estado: visiblesDe(actividad.asignatura.curso.convocatoria.estado) } },
      select: { matricula: { select: { estudianteId: true } } },
    });
    return [...new Set(filas.map((f) => f.matricula.estudianteId))];
  }
  if (!calificacionEvaluacionId) return [];
  const c = await cliente.calificacionEvaluacion.findUnique({
    where: { id: calificacionEvaluacionId },
    select: { matricula: { select: { estudianteId: true, estado: true } }, evaluacion: { select: { calificacionesPublicadasEn: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true } } } } } } } } },
  });
  if (!c?.evaluacion.calificacionesPublicadasEn || c.matricula.estado !== visiblesDe(c.evaluacion.asignatura.curso.convocatoria.estado)) return [];
  return [c.matricula.estudianteId];
}

/** Estudiantes con resultado en el cierre publicado de la asignatura (§12.6); los retirados no reciben el aviso. */
async function estudiantesDelCierre(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const cierreId = texto(datos.cierreId);
  if (!cierreId) return [];
  const cierre = await cliente.cierreCalificacion.findUnique({ where: { id: cierreId }, select: { estado: true } });
  if (cierre?.estado !== 'publicado') return [];
  const filas = await cliente.resultadoCierre.findMany({ where: { cierreId, matricula: { estado: { in: ['vigente', 'finalizada'] } } }, select: { matricula: { select: { estudianteId: true } } } });
  return [...new Set(filas.map((f) => f.matricula.estudianteId))];
}

/** La persona matriculada (vigente o finalizada) de la matrícula del evento: la que ve su seguimiento (D-283). */
async function estudianteDeLaMatriculaVisible(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const matriculaId = texto(datos.matriculaId);
  if (!matriculaId) return [];
  const m = await cliente.matricula.findFirst({ where: { id: matriculaId, estado: { in: ['vigente', 'finalizada'] } }, select: { estudianteId: true } });
  return m ? [m.estudianteId] : [];
}

/** Compromiso nuevo o con estado cambiado: el estudiante de su matrícula. */
async function estudianteDelCompromiso(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const compromisoId = texto(datos.compromisoId);
  if (!compromisoId) return [];
  const c = await cliente.compromiso.findUnique({ where: { id: compromisoId }, select: { matriculaId: true } });
  return c ? estudianteDeLaMatriculaVisible(cliente, { matriculaId: c.matriculaId }) : [];
}

/**
 * Compromiso vencido (D-288, D-296): según la audiencia del evento, el estudiante o su autor (el tutor, mientras conserve una asignación activa
 * en el curso). Si ya no está pendiente, no se avisa.
 */
async function destinatariosDelCompromisoVencido(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const compromisoId = texto(datos.compromisoId);
  if (!compromisoId) return [];
  const c = await cliente.compromiso.findUnique({ where: { id: compromisoId }, select: { estado: true, autorId: true, matriculaId: true, matricula: { select: { estado: true, convocatoria: { select: { curso: { select: { id: true } } } } } } } });
  if (c?.estado !== 'pendiente') return [];
  if (datos.audiencia === 'tutor') {
    const cursoId = c.matricula.convocatoria.curso?.id;
    // Como el estudiante, el tutor no recibe el aviso de una matrícula retirada (I2).
    if (!cursoId || c.matricula.estado === 'retirada') return [];
    return (await cliente.asignacionTutor.count({ where: { tutorId: c.autorId, cursoId, estado: 'activa' } })) ? [c.autorId] : [];
  }
  return estudianteDeLaMatriculaVisible(cliente, { matriculaId: c.matriculaId });
}

/** Contacto de tutoría o seguimiento (no observaciones internas, D-283) que sigue vigente (no anulado). */
async function estudianteDelRegistro(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const registroId = texto(datos.registroId);
  if (!registroId) return [];
  const r = await cliente.registroSeguimiento.findUnique({ where: { id: registroId }, select: { tipo: true, anuladoEn: true, matriculaId: true } });
  if (!r || r.tipo === 'observacion' || r.anuladoEn) return [];
  return estudianteDeLaMatriculaVisible(cliente, { matriculaId: r.matriculaId });
}

/**
 * Riesgo alto (D-393, D-417), según la audiencia del evento. Estudiante: la persona de la matrícula (vigente o finalizada). Tutores: asignación activa
 * que alcanza la asignatura que subió a Alto (curso completo o la propia); coordinación: asignación activa en el programa. Una matrícula retirada o de una
 * convocatoria cancelada no se avisa; el alcance es el vigente al procesar (D-305).
 */
async function destinatariosDelRiesgoAlto(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const matriculaId = texto(datos.matriculaId);
  const asignaturaId = texto(datos.asignaturaId);
  if (!matriculaId || !asignaturaId) return [];
  const m = await cliente.matricula.findFirst({
    where: { id: matriculaId, estado: { in: ['vigente', 'finalizada'] }, convocatoria: { estado: { not: 'cancelada' } } },
    select: { estudianteId: true, convocatoria: { select: { programaId: true, curso: { select: { id: true, asignaturas: { where: { id: asignaturaId }, select: { id: true } } } } } } },
  });
  const curso = m?.convocatoria.curso;
  if (!m || !curso?.asignaturas.length) return [];
  if (datos.audiencia === 'tutores') {
    const filas = await cliente.asignacionTutor.findMany({ where: { cursoId: curso.id, estado: 'activa', OR: [{ asignaturaId: null }, { asignaturaId }] }, select: { tutorId: true } });
    return [...new Set(filas.map((f) => f.tutorId))];
  }
  if (datos.audiencia === 'coordinacion') {
    const filas = await cliente.asignacionCoordinador.findMany({ where: { programaId: m.convocatoria.programaId, estado: 'activa' }, select: { coordinadorId: true } });
    return [...new Set(filas.map((f) => f.coordinadorId))];
  }
  return [m.estudianteId];
}

/** El tutor de una asignación nueva, mientras siga activa (D-096). */
async function tutorDeLaAsignacion(cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> {
  const asignacionId = texto(datos.asignacionId);
  if (!asignacionId) return [];
  const a = await cliente.asignacionTutor.findFirst({ where: { id: asignacionId, estado: 'activa' }, select: { tutorId: true } });
  return a ? [a.tutorId] : [];
}

/**
 * Suspensión, reanudación o cancelación del curso, según la audiencia del evento. Estudiantes: matrícula vigente (en la cancelación, las retiradas por
 * ella, D-075). Tutores: asignación activa (en la cancelación, las finalizadas por ella, D-090).
 */
const participantesDelCurso = (cancelado: boolean) => async (cliente: ClienteLectura, datos: DatosEvento): Promise<string[]> => {
  const convocatoriaId = texto(datos.convocatoriaId);
  if (!convocatoriaId) return [];
  if (datos.audiencia === 'tutores') {
    const filas = await cliente.asignacionTutor.findMany({
      where: { curso: { convocatoriaId }, ...(cancelado ? { estado: 'finalizada', motivo: 'Convocatoria cancelada' } : { estado: 'activa' }) },
      select: { tutorId: true },
    });
    return [...new Set(filas.map((f) => f.tutorId))];
  }
  if (datos.audiencia !== 'estudiantes') return [];
  const filas = await cliente.matricula.findMany({
    where: { convocatoriaId, ...(cancelado ? { estado: 'retirada', motivoRetiro: 'Convocatoria cancelada' } : { estado: 'vigente' }) },
    select: { estudianteId: true },
  });
  return [...new Set(filas.map((f) => f.estudianteId))];
};
const enlaceDelCurso = (datos: DatosEvento): string | null => (datos.audiencia === 'tutores' ? ENLACES.misCursosTutor() : datos.audiencia === 'estudiantes' ? ENLACES.miCurso() : null);

/** Estudiante con matrícula vigente al que cambiaron de grupo (D-122, D-300). */
const estudianteDelCambioDeGrupo = estudianteDeLaMatricula;

const aPostulaciones = () => ENLACES.postulaciones();

/**
 * Catálogo de tipos (§14.2, D-290…D-297). Cubre las 14 categorías; los tipos aún no enganchados quedan declarados sin destinatarios.
 * El «Recordatorio de plazo» está inactivo: pendiente de definición institucional.
 */
export const CATALOGO: Record<TipoNotificacion, DefinicionTipo> = {
  postulacion_recibida: { ...declarado('postulaciones_nuevas', 'Nueva postulación', 'Hay una nueva postulación para revisar.'), enlace: () => ENLACES.revisionPostulaciones(), destinatarios: coordinadoresDelPrograma },
  convocatoria_cerrada: {
    ...declarado('cambios_estado_postulacion', 'Cerró la convocatoria', 'La convocatoria cerró; tu postulación sigue en revisión.'),
    cuerpoDe: (datos) => (datos.borrador === true ? 'La convocatoria cerró y ya no se puede enviar tu postulación.' : 'La convocatoria cerró; tu postulación sigue en revisión.'),
    enlace: aPostulaciones,
    destinatarios: postulanteDeLaPostulacion,
  },
  correccion_reenviada: { ...declarado('postulaciones_nuevas', 'Corrección reenviada', 'Un postulante reenvió su corrección para revisar.'), enlace: () => ENLACES.revisionPostulaciones(), destinatarios: coordinadoresDelPrograma },
  documentos_pendientes: declarado('documentos_pendientes', 'Documentos pendientes', 'Tu postulación tiene documentos pendientes.'),
  correccion_solicitada: { ...declarado('solicitudes_correccion', 'Corrección solicitada', 'Se solicitó una corrección en tu postulación.'), enlace: aPostulaciones, destinatarios: postulanteDeLaPostulacion },
  estado_postulacion_cambiado: { ...declarado('cambios_estado_postulacion', 'Cambió el estado de tu postulación', 'El estado de tu postulación cambió.'), enlace: aPostulaciones, destinatarios: postulanteDeLaPostulacion },
  admision_resuelta: { ...declarado('admisiones', 'Resultado de admisión', 'Hay una decisión sobre tu admisión.'), enlace: () => ENLACES.postulaciones(), destinatarios: postulanteDeLaPostulacion },
  oferta_vacante_enviada: { ...declarado('admisiones', 'Oferta de vacante', 'Tienes una oferta de vacante pendiente de respuesta.'), enlace: () => ENLACES.postulaciones(), destinatarios: postulanteDeLaPostulacion },
  matricula_registrada: { ...declarado('matriculas', 'Matrícula registrada', 'Se registró tu matrícula.'), enlace: () => ENLACES.miCurso(), destinatarios: estudianteDeLaMatricula },
  oferta_vacante_vencida: { ...declarado('vencimientos', 'Oferta de vacante vencida', 'Venció el plazo para responder tu oferta de vacante.'), enlace: aPostulaciones, destinatarios: postulanteDeLaPostulacion },
  compromiso_vencido: {
    ...declarado('vencimientos', 'Compromiso vencido', 'Un compromiso venció sin cumplirse.'),
    enlace: (datos) => (datos.audiencia === 'tutor' ? (texto(datos.matriculaId) ? ENLACES.seguimientoDelEstudiante(texto(datos.matriculaId)!) : null) : ENLACES.miCurso()),
    destinatarios: destinatariosDelCompromisoVencido,
  },
  recordatorio_plazo: { ...declarado('vencimientos', 'Recordatorio de plazo', 'Se acerca un plazo.'), activo: false },
  actividad_publicada: {
    ...declarado('actividades_nuevas', 'Nueva actividad', 'Se publicó una actividad en tu curso.'),
    enlace: (datos) => (typeof datos.actividadId === 'string' ? ENLACES.actividadEstudiante(datos.actividadId) : null),
    destinatarios: estudiantesDeLaActividad,
    listoEn: fechaDePublicacionPendiente,
  },
  evaluacion_publicada: {
    ...declarado('actividades_nuevas', 'Nueva evaluación', 'Se publicó una evaluación en tu curso.'),
    enlace: (datos) => (typeof datos.evaluacionId === 'string' ? ENLACES.evaluacionEstudiante(datos.evaluacionId) : null),
    destinatarios: estudiantesDeLaEvaluacionPublicada,
    listoEn: fechaDePublicacionPendiente,
  },
  entregas_por_revisar: { ...declarado('entregas_pendientes', 'Entregas por revisar', 'Hay entregas pendientes de revisión.'), enlace: () => ENLACES.porRevisar(), destinatarios: tutoresDeLaAsignatura },
  calificacion_publicada: { ...declarado('calificaciones', 'Calificación publicada', 'Se publicó una calificación.'), enlace: () => ENLACES.calificacionesEstudiante(), destinatarios: estudiantesConNotaPublicada },
  calificacion_actualizada: { ...declarado('calificaciones', 'Calificación actualizada', 'Se actualizó una calificación.'), enlace: () => ENLACES.calificacionesEstudiante(), destinatarios: estudiantesDeLaNotaCambiada },
  resultados_publicados: { ...declarado('publicacion_resultados', 'Resultados publicados', 'Se publicaron resultados de tu curso.'), enlace: () => ENLACES.calificacionesEstudiante(), destinatarios: estudiantesDelCierre },
  seguimiento_registrado: { ...declarado('seguimiento_academico', 'Seguimiento académico', 'Hay novedades en tu seguimiento académico.'), enlace: () => ENLACES.miCurso(), destinatarios: estudianteDelRegistro },
  compromiso_asignado: { ...declarado('compromisos', 'Nuevo compromiso', 'Tienes un compromiso nuevo.'), enlace: () => ENLACES.miCurso(), destinatarios: estudianteDelCompromiso },
  compromiso_estado_cambiado: { ...declarado('compromisos', 'Compromiso actualizado', 'El estado de uno de tus compromisos cambió.'), enlace: () => ENLACES.miCurso(), destinatarios: estudianteDelCompromiso },
  tutor_asignado: { ...declarado('eventos_relevantes_curso', 'Nueva asignación como tutor', 'Se te asignó un curso o una asignatura como tutor.'), enlace: () => ENLACES.misCursosTutor(), destinatarios: tutorDeLaAsignacion },
  grupo_cambiado: { ...declarado('eventos_relevantes_curso', 'Cambio en tu grupo', 'Hubo un cambio en tu grupo.'), enlace: () => ENLACES.miCurso(), destinatarios: estudianteDelCambioDeGrupo },
  evaluacion_invalidada: {
    categoria: 'eventos_relevantes_curso',
    canales: INTERNA_Y_CORREO,
    activo: true,
    titulo: 'Una evaluación fue invalidada',
    cuerpo: 'Una evaluación de tu curso fue invalidada. Abre el aviso para ver su estado.',
    enlace: (datos) => (typeof datos.evaluacionId === 'string' ? ENLACES.evaluacionEstudiante(datos.evaluacionId) : null),
    destinatarios: estudiantesDeLaEvaluacion,
  },
  curso_suspendido: { ...declarado('eventos_relevantes_curso', 'Curso suspendido', 'Tu curso fue suspendido.'), enlace: enlaceDelCurso, destinatarios: participantesDelCurso(false) },
  curso_reanudado: { ...declarado('eventos_relevantes_curso', 'Curso reanudado', 'Tu curso fue reanudado.'), enlace: enlaceDelCurso, destinatarios: participantesDelCurso(false) },
  curso_cancelado: { ...declarado('eventos_relevantes_curso', 'Curso cancelado', 'Tu curso fue cancelado.'), enlace: enlaceDelCurso, destinatarios: participantesDelCurso(true) },
  riesgo_alto_estudiante: {
    ...declarado(
      'seguimiento_academico',
      'Riesgo académico en una asignatura',
      'En una de tus asignaturas ya no es posible alcanzar la nota mínima con lo que queda por evaluar. Conversa con tu tutor o tutora para revisar tu situación.',
    ),
    enlace: () => ENLACES.miCurso(),
    destinatarios: destinatariosDelRiesgoAlto,
  },
  riesgo_alto_seguimiento: {
    ...declarado('seguimiento_academico', 'Estudiante en riesgo alto', 'Un estudiante de tu seguimiento pasó a riesgo académico alto en una asignatura. Abre el aviso para ver su seguimiento.'),
    enlace: (datos) => (datos.audiencia === 'tutores' && texto(datos.matriculaId) ? ENLACES.seguimientoDelEstudiante(texto(datos.matriculaId)!) : ENLACES.seguimientoGestion()),
    destinatarios: destinatariosDelRiesgoAlto,
  },
};
