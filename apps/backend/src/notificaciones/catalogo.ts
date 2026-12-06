import type { CanalNotificacion, CategoriaNotificacion, TipoNotificacion } from '../generated/prisma/client.js';
import { estadoDeCurso } from '../cursos/estado.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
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
export type ClienteLectura = Pick<PrismaService, 'asignacionCoordinador' | 'evaluacion' | 'matricula' | 'postulacion'>;

export type DatosEvento = Record<string, unknown>;

export interface DefinicionTipo {
  categoria: CategoriaNotificacion;
  canales: readonly CanalNotificacion[];
  /** Un tipo inactivo está declarado pero no genera notificaciones (decisión pendiente). */
  activo: boolean;
  /** Plantillas genéricas, sin datos sensibles (D-297): ni notas, ni motivos, ni contenido de mensajes. */
  titulo: string;
  cuerpo: string;
  /** Ruta interna de la lista cerrada de `ENLACES`; `null` si el aviso no lleva enlace. */
  enlace: (datos: DatosEvento) => string | null;
  /** Personas a notificar, con el alcance vigente al procesar el evento (D-305). */
  destinatarios: (cliente: ClienteLectura, datos: DatosEvento) => Promise<string[]>;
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

const aPostulaciones = () => ENLACES.postulaciones();

/**
 * Catálogo de tipos (§14.2, D-290…D-297). Cubre las 14 categorías; los tipos aún no enganchados quedan declarados sin destinatarios.
 * El «Recordatorio de plazo» está inactivo: pendiente de definición institucional.
 */
export const CATALOGO: Record<TipoNotificacion, DefinicionTipo> = {
  postulacion_recibida: { ...declarado('postulaciones_nuevas', 'Nueva postulación', 'Hay una nueva postulación para revisar.'), enlace: () => ENLACES.revisionPostulaciones(), destinatarios: coordinadoresDelPrograma },
  documentos_pendientes: declarado('documentos_pendientes', 'Documentos pendientes', 'Tu postulación tiene documentos pendientes.'),
  correccion_solicitada: { ...declarado('solicitudes_correccion', 'Corrección solicitada', 'Se solicitó una corrección en tu postulación.'), enlace: aPostulaciones, destinatarios: postulanteDeLaPostulacion },
  estado_postulacion_cambiado: { ...declarado('cambios_estado_postulacion', 'Cambió el estado de tu postulación', 'El estado de tu postulación cambió.'), enlace: aPostulaciones, destinatarios: postulanteDeLaPostulacion },
  admision_resuelta: { ...declarado('admisiones', 'Resultado de admisión', 'Hay una decisión sobre tu admisión.'), enlace: () => ENLACES.postulaciones(), destinatarios: postulanteDeLaPostulacion },
  oferta_vacante_enviada: { ...declarado('admisiones', 'Oferta de vacante', 'Tienes una oferta de vacante pendiente de respuesta.'), enlace: () => ENLACES.postulaciones(), destinatarios: postulanteDeLaPostulacion },
  matricula_registrada: { ...declarado('matriculas', 'Matrícula registrada', 'Se registró tu matrícula.'), enlace: () => ENLACES.miCurso(), destinatarios: estudianteDeLaMatricula },
  oferta_vacante_vencida: { ...declarado('vencimientos', 'Oferta de vacante vencida', 'Venció el plazo para responder tu oferta de vacante.'), enlace: aPostulaciones, destinatarios: postulanteDeLaPostulacion },
  compromiso_vencido: declarado('vencimientos', 'Compromiso vencido', 'Un compromiso venció sin cumplirse.'),
  recordatorio_plazo: { ...declarado('vencimientos', 'Recordatorio de plazo', 'Se acerca un plazo.'), activo: false },
  actividad_publicada: declarado('actividades_nuevas', 'Nueva actividad', 'Se publicó una actividad en tu curso.'),
  entregas_por_revisar: declarado('entregas_pendientes', 'Entregas por revisar', 'Hay entregas pendientes de revisión.'),
  calificacion_publicada: declarado('calificaciones', 'Calificación publicada', 'Se publicó una calificación.'),
  resultados_publicados: declarado('publicacion_resultados', 'Resultados publicados', 'Se publicaron resultados de tu curso.'),
  seguimiento_registrado: declarado('seguimiento_academico', 'Seguimiento académico', 'Hay novedades en tu seguimiento académico.'),
  compromiso_asignado: declarado('compromisos', 'Nuevo compromiso', 'Tienes un compromiso nuevo.'),
  evaluacion_invalidada: {
    categoria: 'eventos_relevantes_curso',
    canales: INTERNA_Y_CORREO,
    activo: true,
    titulo: 'Una evaluación fue invalidada',
    cuerpo: 'Una evaluación de tu curso fue invalidada. Abre el aviso para ver su estado.',
    enlace: (datos) => (typeof datos.evaluacionId === 'string' ? ENLACES.evaluacionEstudiante(datos.evaluacionId) : null),
    destinatarios: estudiantesDeLaEvaluacion,
  },
  curso_suspendido: declarado('eventos_relevantes_curso', 'Curso suspendido', 'Tu curso fue suspendido.'),
};
