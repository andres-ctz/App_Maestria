/** Tipos, adaptadores, validaciones, mensajes y reloj de las evaluaciones en línea (§11, fases A y B, D-181…D-232). Sin dependencias de servidor. */
import { ZONA_HORARIA, LOCALE } from "@/lib/config/region"
import { NOTA_MINIMA_APROBACION } from "@/lib/config/calificaciones"
import {
  MAX_ARCHIVOS_RETROALIMENTACION,
  MOTIVO_MAX,
  MOTIVO_MIN,
  EXTENSIONES_ENTREGA,
  aEntregasPorRevisar,
  esFechaHoraLocal,
  idValido,
  motivoValido,
  type AdjuntoApi,
  type CursoActividadesApi,
  type DisponibilidadApi,
  type EntregaPorRevisarApi,
  type FechaHoraApi,
  type PersonaApi,
} from "@/lib/actividades/tipos"

export { esFechaHoraLocal, idValido, motivoValido, MAX_ARCHIVOS_RETROALIMENTACION, MOTIVO_MAX, MOTIVO_MIN }
export type { AdjuntoApi, CursoActividadesApi, DisponibilidadApi, FechaHoraApi, PersonaApi }

export type TipoPreguntaApi = "seleccion_unica" | "seleccion_multiple" | "verdadero_falso" | "respuesta_corta" | "respuesta_larga"
export type NavegacionApi = "libre" | "secuencial"
export type MomentoRevisionApi = "al_enviar" | "al_cierre" | "al_publicar" | "nunca"
/** `sistema`: el curso pasó a Suspendido, Finalizado o Cancelado con el intento en curso (D-207). */
export type OrigenFinApi = "estudiante" | "tiempo" | "cierre_general" | "sistema" | "invalidacion"
export type EstadoEvaluacionApi = "borrador" | "publicada"
export type AccionEvaluacion = "publicar" | "retirar" | "borrar"
export type MotivoSinInicioApi = "borrador" | "programada" | "cerrada" | "curso-no-iniciado" | "curso-solo-lectura" | "intentos-agotados" | "invalidada"

// ------------------------------------------------------------------ límites (D-190 y banco)
export const MAX_TITULO = 200
export const MAX_INSTRUCCIONES = 10_000
export const MAX_ENUNCIADO = 5000
export const MAX_TEXTO_OPCION = 1000
export const MIN_OPCIONES = 2
export const MAX_OPCIONES = 10
export const MAX_TEMA = 100
export const MAX_DURACION_MINUTOS = 480
export const MAX_INTENTOS = 10
export const MAX_PREGUNTAS_EVALUACION = 100
export const MAX_PUNTOS = 9999.99
/** Preguntas abiertas (D-209, D-210, D-214, D-215): cotas del backend (`reglas.ts` y `dto.ts`). */
export const MAX_TEXTO_CORTA = 500
export const MAX_TEXTO_LARGA = 20_000
export const MAX_RESPUESTA_MODELO = 5000
export const MAX_COMENTARIO_PREGUNTA = 2000
export const MAX_RETROALIMENTACION_EVALUACION = 5000
export const MIN_TAMANO_ADJUNTO_MB = 1
export const MAX_TAMANO_ADJUNTO_MB = 20
export const MAX_ADJUNTOS_RESPUESTA = 5
/** Cada cuántos segundos se guardan las respuestas pendientes durante la rendición. */
export const SEGUNDOS_GUARDADO = 20
/** Umbrales (segundos restantes) en que el lector de pantalla anuncia el tiempo. */
export const UMBRALES_ANUNCIO = [300, 60] as const

// ------------------------------------------------------------------ API: banco
/** Adjuntos que admite una pregunta abierta (D-209); `null` = no admite. */
export interface ConfigAdjuntosApi {
  formatos: string[]
  tamanoMaximoMb: number
  maxArchivos: number
}

export interface OpcionTutorApi {
  id: string
  orden: number
  texto: string
  correcta: boolean
}

export interface TemaApi {
  id: string
  nombre: string
  totalPreguntas: number
}

export interface VersionPreguntaApi {
  numero: number
  enunciado: string
  motivo: string | null
  autor: string
  creadoEn: FechaHoraApi
  opciones: OpcionTutorApi[]
  /** Solo las abiertas. */
  adjuntos: ConfigAdjuntosApi | null
  respuestaModelo: string | null
}

export interface PreguntaApi {
  id: string
  asignaturaId: string
  tipo: TipoPreguntaApi
  tema: { id: string; nombre: string } | null
  versionActual: number
  archivada: boolean
  enunciado: string
  opciones: OpcionTutorApi[]
  adjuntos: ConfigAdjuntosApi | null
  respuestaModelo: string | null
  enEvaluaciones: number
  creadaPor: string
  creadaEn: FechaHoraApi
  versiones?: VersionPreguntaApi[]
}

export interface BancoApi {
  asignatura: { id: string; nombre: string }
  curso: { id: string; nombre: string }
  soloLectura: boolean
  temas: TemaApi[]
  preguntas: PreguntaApi[]
}

// ------------------------------------------------------------------ API: estadísticas de una evaluación (tutor y gestión, solo lectura)
export interface PreguntaEstadisticaApi {
  preguntaId: string
  version: number
  enunciado: string
  tipo: TipoPreguntaApi
  origen: "fija" | "grupo"
  grupo: { nombre: string | null; orden: number } | null
  puntosPosibles: number
  presentada: number
  correctas: number
  parciales: number
  incorrectas: number
  sinResponder: number
  porRevisar: number
  puntosMedios: number | null
  /** De 0 a 1; nula si la pregunta no se presentó a nadie. */
  tasaAcierto: number | null
  tasaError: number | null
}

export interface EstadisticasEvaluacionApi {
  evaluacion: { id: string; titulo: string; disponibilidad: DisponibilidadApi; calificacionesPublicadas: boolean; asignatura: { id: string; nombre: string }; curso: { id: string; nombre: string } }
  resumen: {
    promedio: number | null
    notaMaxima: number | null
    notaMinima: number | null
    aprobados: number
    noAprobados: number
    noRendidas: number
    calificadas: number
    sinCalificacion: number
    provisional: boolean
    esperados: number
    notaMinimaAprobacion: number
  }
  preguntas: PreguntaEstadisticaApi[]
  masErrores: PreguntaEstadisticaApi[]
  masAciertos: PreguntaEstadisticaApi[]
}

// ------------------------------------------------------------------ API: evaluaciones (tutor y gestión)
export interface ResumenEvaluacionApi {
  id: string
  titulo: string
  estado: EstadoEvaluacionApi
  disponibilidad: DisponibilidadApi
  fechaPublicacion: FechaHoraApi
  fechaApertura: FechaHoraApi
  fechaCierre: FechaHoraApi
  cierreVigente: FechaHoraApi
  duracionMinutos: number
  intentosMaximos: number
  navegacion: NavegacionApi
  version: number
  totalPreguntas: number
  puntosTotales: number
  rindieron: number
  esperados: number
}

export interface PreguntaDeEvaluacionApi {
  id: string
  orden: number
  preguntaId: string
  tipo: TipoPreguntaApi
  puntos: number
  obligatoria: boolean
  version: number
  versionActualDelBanco: number
  desactualizada: boolean
  archivada: boolean
  enunciado: string
  opciones: OpcionTutorApi[]
  adjuntos: ConfigAdjuntosApi | null
  respuestaModelo: string | null
}

/** Pregunta dentro de un grupo al azar: la misma foto que una fija, sin orden, puntos ni obligatoria (esos son del grupo). */
export type PreguntaDeGrupoApi = Omit<PreguntaDeEvaluacionApi, "orden" | "puntos" | "obligatoria">

/** D-233…D-244: grupo al azar. Cada estudiante recibe `cantidad` preguntas sorteadas de `preguntas`; `puntos` es por pregunta. */
export interface GrupoDeEvaluacionApi {
  id: string
  orden: number
  nombre: string | null
  tema: { id: string; nombre: string } | null
  cantidad: number
  puntos: number
  obligatoria: boolean
  preguntas: PreguntaDeGrupoApi[]
}

export interface PermisosEvaluacionApi {
  gestion: boolean
  libre: boolean
  motivoObligatorio: boolean
  fechas: boolean
  estructura: boolean
  bajarIntentos: boolean
  publicar: boolean
  retirarPublicacion: boolean
  borrar: boolean
  actualizarVersiones: boolean
  /** D-250: el tutor puede invalidar la evaluación. */
  invalidar: boolean
  /** D-253: crear la evaluación sustituta (invalidada, sin sustituta, curso que admite crear). */
  sustituir: boolean
}

export interface EvaluacionTutorApi extends ResumenEvaluacionApi {
  asignatura: { id: string; nombre: string }
  curso: CursoActividadesApi
  soloLectura: boolean
  instrucciones: string | null
  ordenAleatorioPreguntas: boolean
  ordenAleatorioOpciones: boolean
  verRespuestas: MomentoRevisionApi
  verAciertos: MomentoRevisionApi
  verCorrectas: MomentoRevisionApi
  preguntas: PreguntaDeEvaluacionApi[]
  grupos: GrupoDeEvaluacionApi[]
  creadoPor: string
  creadoEn: string
  actualizadaEn: FechaHoraApi
  /** D-197: cuándo se publicaron las calificaciones (no se retiran). */
  calificacionesPublicadasEn: FechaHoraApi | null
  permisos: PermisosEvaluacionApi
  /** D-250…D-252: invalidada = solo lectura e irreversible. */
  invalidada: { en: FechaHoraApi; motivo: string; por: string } | null
  /** D-253: la evaluación invalidada a la que esta sustituye y la que sustituye a esta. */
  sustituyeA: { id: string; titulo: string } | null
  sustituidaPor: { id: string; titulo: string } | null
  avisos: string[]
  totalIntentos: number
  historial: { version: number; cambiadoEn: FechaHoraApi; cambiadoPor: string; motivo: string | null; campos: string[] }[]
  registroDisponibilidad: { tipo: string; ciclo: number; efectivoEn: FechaHoraApi; registradoEn: string; origen: "sistema" | "usuario"; actor: string | null; motivo: string | null }[]
}

export interface EvaluacionesDeAsignaturaApi {
  asignatura: { id: string; nombre: string }
  curso: CursoActividadesApi
  soloLectura: boolean
  evaluaciones: ResumenEvaluacionApi[]
}

export interface EvaluacionesDeCursoApi {
  curso: CursoActividadesApi
  asignaturas: { id: string; nombre: string; evaluaciones: ResumenEvaluacionApi[] }[]
}

export interface IndiceEvaluacionesApi {
  cursos: (CursoActividadesApi & {
    soloLectura: boolean
    asignaturas: { id: string; nombre: string; totalEvaluaciones: number; totalPublicadas: number; totalPreguntasBanco: number }[]
  })[]
}

export interface IntentoResumenTutorApi {
  id: string
  matriculaId: string
  estudiante: string
  numero: number
  estado: "en_curso" | "finalizado"
  iniciadoEn: FechaHoraApi
  limiteEn: FechaHoraApi
  finalizadoEn: FechaHoraApi | null
  origenFin: OrigenFinApi | null
  puntosObtenidos: number | null
  puntosPosibles: number
  notaAutomatica: number | null
  pendienteRevision: boolean
  /** Puntos con la revisión y los ajustes manuales; nulo mientras el intento está en curso. */
  puntosEfectivos: number | null
  /** Abiertas respondidas todavía sin revisar; nulo mientras el intento está en curso. */
  pendientes: number | null
  /** Nota sobre 100 con los puntos efectivos; nulo con pendientes o en curso. */
  notaFinal: number | null
  /** Es el intento que cuenta para la calificación del estudiante (D-198). */
  cuenta: boolean
  /** En curso con el límite ya pasado, todavía sin cerrar: no es un intento activo. */
  vencido: boolean
  respondidas: number
  totalPreguntas: number
}

export interface IntentosDeEvaluacionApi {
  evaluacion: { id: string; titulo: string; asignatura: { id: string; nombre: string }; curso: CursoActividadesApi }
  intentos: IntentoResumenTutorApi[]
}

export interface AdjuntoRespuestaApi extends AdjuntoApi {
  /** ISO UTC. */
  subidoEn: string
}

export interface PuntuacionApi {
  puntos: number
  tipo: "revision" | "ajuste"
  comentario: string | null
  version: number
  revisadaPor: string
  actualizadaEn: FechaHoraApi
}

export interface CambioPuntuacionApi {
  version: number
  tipo: "revision" | "ajuste"
  cambiadoEn: FechaHoraApi
  cambiadoPor: string
  motivo: string | null
  puntosAntes: number | null
  puntosDespues: number
  comentario: string | null
}

/** Una pregunta de un intento finalizado, para la revisión del tutor y de la administración. */
export interface PreguntaRevisionApi {
  /** Id de la pregunta del intento: es el que va en la ruta de la puntuación. */
  id: string
  ordenMostrado: number
  tipo: TipoPreguntaApi
  enunciado: string
  puntos: number
  obligatoria: boolean
  respondida: boolean
  /** Acierto automático de las cerradas; nulo en las abiertas. */
  correcta: boolean | null
  /** Puntos automáticos del cierre: nulo en una abierta respondida (por revisar). */
  puntosObtenidos: number | null
  /** Manual si existe; si no, el automático; nulo = pendiente de revisión. */
  puntosEfectivos: number | null
  pendiente: boolean
  elegidas: string[]
  opciones: OpcionTutorApi[]
  /** Solo las abiertas. */
  texto: string | null
  adjuntos: AdjuntoRespuestaApi[]
  adjuntosPermitidos: ConfigAdjuntosApi | null
  respuestaModelo: string | null
  puntuacion: PuntuacionApi | null
  historial: CambioPuntuacionApi[]
  /** Grupo al azar del que salió la pregunta; nulo si es fija. */
  grupo: { id: string; nombre: string | null; orden: number } | null
}

export interface IntentoDetalleTutorApi extends IntentoResumenTutorApi {
  evaluacionId: string
  evaluacionTitulo: string
  /** D-197: tras publicar, todo cambio de la revisión lleva motivo. */
  calificacionesPublicadas: boolean
  /** `revisar`: el tutor con alcance puede puntuar (intento finalizado y curso que admite calificar). */
  permisos: { revisar: boolean }
  /** Calificación del estudiante en la evaluación (del intento que cuenta, que puede ser otro). */
  calificacion: { id: string; intentoNumero: number | null; nota: number; noRendida: boolean } | null
  preguntas: PreguntaRevisionApi[]
}

// ------------------------------------------------------------------ API: calificaciones de la evaluación (fase B, D-197, D-198, D-211, D-216)
export type EstadoCalificacionEstudiante = "sin_rendir" | "en_curso" | "por_revisar" | "sin_calificar" | "calificada" | "no_rendida"
export type BloqueoPublicacion = "no-publicada" | "ya-publicadas" | "evaluacion-no-cerrada" | "solicitudes-plazo-pendientes" | "plazos-individuales-abiertos" | "intentos-en-curso" | "estudiantes-sin-calificar" | "sin-calificaciones"
export type MotivoPorRevisar = "abiertas-sin-revisar" | "sin-calificar" | "sin-rendir" | "intento-posterior"

export interface IntentoDeCalificacionApi {
  id: string
  numero: number
  estado: "en_curso" | "finalizado"
  finalizadoEn: FechaHoraApi | null
  /** Nota automática del cierre (parcial si había abiertas por revisar). */
  notaAutomatica: number | null
  puntosEfectivos: number | null
  pendientes: number | null
  /** Nulo con abiertas por revisar o con el intento en curso. */
  notaFinal: number | null
  cuenta: boolean
}

export interface CalificacionEvaluacionApi {
  id: string
  matriculaId: string
  nota: number
  noRendida: boolean
  intentoId: string | null
  intentoNumero: number | null
  retroalimentacion: string | null
  version: number
  calificadoPor: string
  actualizadaEn: FechaHoraApi
  /** Vigentes y retirados (el tutor y la administración ven el historial). */
  archivos: AdjuntoApi[]
}

export interface CambioCalificacionEvaluacionApi {
  version: number
  tipo: string
  etiqueta: string
  cambiadoPor: string
  cambiadoEn: FechaHoraApi
  motivo: string | null
  detalle: string | null
}

export interface CalificacionEvaluacionDetalleApi extends CalificacionEvaluacionApi {
  historial: CambioCalificacionEvaluacionApi[]
}

export interface EstudianteCalificacionApi {
  matriculaId: string
  estudiante: PersonaApi
  estado: EstadoCalificacionEstudiante
  intentos: IntentoDeCalificacionApi[]
  /** D-198: el último intento finalizado, que el tutor confirma (o cambia con motivo). */
  intentoPreseleccionadoId: string | null
  /** Llegó un intento finalizado después del que cuenta: conviene revisarlo. */
  hayIntentoPosterior: boolean
  calificacion: CalificacionEvaluacionApi | null
  /** D-246…D-248: cierre que rige para este estudiante y si todavía está abierto. */
  cierreEfectivo: FechaHoraApi | null
  plazoAbierto: boolean
}

export interface CalificacionesDeEvaluacionApi {
  evaluacion: { id: string; titulo: string; disponibilidad: DisponibilidadApi; cierreVigente: FechaHoraApi; invalidada: { en: FechaHoraApi; motivo: string } | null; asignatura: { id: string; nombre: string }; curso: CursoActividadesApi }
  publicadasEn: FechaHoraApi | null
  permisos: {
    calificar: boolean
    /** D-216: tras el cierre de la evaluación. */
    registrarNoRendida: boolean
    publicar: boolean
    /** Por qué no se puede publicar hoy (nulo si se puede). */
    bloqueoPublicacion: BloqueoPublicacion | null
    avisoSoloLectura: string | null
  }
  resumen: Record<EstadoCalificacionEstudiante, number> & { total: number }
  /** Conteos del diálogo de publicación. */
  publicacion: { calificaciones: number; sinCalificar: number; intentosEnCurso: number }
  estudiantes: EstudianteCalificacionApi[]
}

/** Respuesta de «No rendida»: cuántas se registraron y la lista ya actualizada. */
export interface ResultadoNoRendidaApi {
  registradas: number
  omitidas: number
  calificaciones: CalificacionesDeEvaluacionApi
}

/** Bandeja «Por revisar» (D-216, D-220): entregas de actividades y evaluaciones. */
export interface EvaluacionPorRevisarApi {
  evaluacionId: string
  matriculaId: string
  evaluacion: { id: string; titulo: string; cierre: FechaHoraApi }
  asignatura: { id: string; nombre: string }
  curso: CursoActividadesApi
  sujeto: string
  intentos: number
  /** Nulo si el estudiante no rindió. */
  ultimoEnvio: FechaHoraApi | null
  /** Último intento finalizado; nulo si no rindió. */
  intentoId: string | null
  /** Abiertas respondidas del último intento sin revisar. */
  pendientes: number
  motivo: MotivoPorRevisar
}

export interface PorRevisarApi {
  entregas: EntregaPorRevisarApi[]
  evaluaciones: EvaluacionPorRevisarApi[]
}

// ------------------------------------------------------------------ API: estudiante
export interface ResumenEstudianteApi {
  id: string
  titulo: string
  asignatura: { id: string; nombre: string }
  disponibilidad: DisponibilidadApi
  fechaApertura: FechaHoraApi
  fechaCierre: FechaHoraApi
  duracionMinutos: number
  intentosMaximos: number
  intentosUsados: number
  navegacion: NavegacionApi
  totalPreguntas: number
  intentoEnCursoId: string | null
  puedeIniciar: boolean
  motivoSinInicio: MotivoSinInicioApi | null
  /** D-213: la nota solo existe tras la publicación de las calificaciones; antes, nulo. */
  nota: number | null
  /** D-245…D-248: `fechaCierre` es el cierre efectivo; sin motivo (D-178). */
  plazoExtendido: boolean
  cierreOriginal: FechaHoraApi | null
  /** Minutos adicionales (0 si no hay). `duracionMinutos` ya los incluye. */
  tiempoAdicional: number
  invalidada: { en: FechaHoraApi; motivo: string } | null
}

export interface MisEvaluacionesApi {
  cursos: (CursoActividadesApi & { soloLectura: boolean; evaluaciones: ResumenEstudianteApi[] })[]
}

export interface IntentoListadoApi {
  id: string
  numero: number
  estado: "en_curso" | "finalizado"
  iniciadoEn: FechaHoraApi
  limiteEn: FechaHoraApi
  finalizadoEn: FechaHoraApi | null
  origenFin: OrigenFinApi | null
}

/** Calificación publicada del estudiante (D-197, D-213, D-215). */
export interface CalificacionEstudianteEvaluacionApi {
  calificacionId: string
  nota: number
  noRendida: boolean
  intentoNumero: number | null
  retroalimentacion: string | null
  archivos: { archivoId: string; nombre: string; formato: string; tipoMime: string; tamano: number }[]
  publicadaEn: FechaHoraApi
}

export interface EvaluacionEstudianteApi extends ResumenEstudianteApi {
  instrucciones: string | null
  curso: CursoActividadesApi
  intentos: IntentoListadoApi[]
  /** Nula hasta que el tutor publique las calificaciones. */
  calificacion: CalificacionEstudianteEvaluacionApi | null
}

export interface OpcionEstudianteApi {
  id: string
  texto: string
  /** Solo si la configuración de la evaluación ya permite ver las correctas (D-196, D-205). */
  correcta?: boolean
}

export interface AdjuntoEstudianteApi {
  archivoId: string
  nombre: string
  formato: string
  tamano: number
  /** ISO UTC. */
  subidoEn: string
}

export interface PreguntaIntentoApi {
  id: string
  orden: number
  tipo: TipoPreguntaApi
  enunciado: string
  puntos: number
  obligatoria: boolean
  opciones: OpcionEstudianteApi[]
  /** Solo las abiertas: lo que admite adjuntar (D-209); nulo = no admite. */
  adjuntosPermitidos?: ConfigAdjuntosApi | null
  /** `texto` y `adjuntos` son de las abiertas (D-210); `opcionIds`, de las cerradas. */
  respuesta?: { opcionIds: string[]; texto: string | null; adjuntos: AdjuntoEstudianteApi[]; guardadoEn: FechaHoraApi } | null
  respondida?: boolean
  /** Solo si D-196 ya permite ver los aciertos (las abiertas, solo con las calificaciones publicadas). */
  acerto?: boolean
  /** D-214: solo si D-196 ya permite ver las respuestas correctas. */
  respuestaModelo?: string | null
  /** D-215: solo con las calificaciones publicadas. */
  puntosObtenidos?: number | null
  comentario?: string | null
}

/** Respuesta de subir o quitar un adjunto de una respuesta: la pregunta con sus adjuntos vigentes. */
export interface AdjuntosRespuestaApi {
  ahora: string
  preguntaId: string
  respondida: boolean
  guardadoEn: FechaHoraApi
  adjuntos: AdjuntoEstudianteApi[]
}

/** Solo con las calificaciones publicadas (D-213): puntos y nota de este intento. */
export interface ResultadoIntentoApi {
  puntosObtenidos: number
  puntosPosibles: number
  pendientes: number
  nota: number | null
}

export interface IntentoEstudianteApi {
  id: string
  evaluacionId: string
  titulo: string
  numero: number
  estado: "en_curso" | "finalizado"
  iniciadoEn: FechaHoraApi
  limiteEn: FechaHoraApi
  finalizadoEn: FechaHoraApi | null
  origenFin: OrigenFinApi | null
  navegacion: NavegacionApi
  totalPreguntas: number
  respondidas: number
  preguntaActual: number | null
  revision: { respuestas: boolean; aciertos: boolean; correctas: boolean }
  resultado: ResultadoIntentoApi | null
  preguntas: PreguntaIntentoApi[]
}

/** `ahora` es el reloj del servidor en el momento de la respuesta (ISO): con él se sincroniza el temporizador. */
export interface VistaIntentoApi {
  ahora: string
  intento: IntentoEstudianteApi
  retomado?: boolean
}

export interface ResultadoEnvioApi {
  resumen: { total: number; respondidas: number; sinResponder: number }
  intento: IntentoEstudianteApi
  ahora: string
}

// ------------------------------------------------------------------ adaptadores (tolerantes a listas ausentes)
const lista = <T>(valor: T[] | null | undefined): T[] => (Array.isArray(valor) ? valor : [])

const aConfigAdjuntos = (c: ConfigAdjuntosApi | null | undefined): ConfigAdjuntosApi | null => (c ? { ...c, formatos: lista(c.formatos) } : null)
const aAbierta = <T extends { adjuntos?: ConfigAdjuntosApi | null; respuestaModelo?: string | null }>(x: T) => ({ ...x, adjuntos: aConfigAdjuntos(x.adjuntos), respuestaModelo: x.respuestaModelo ?? null })

export const aPregunta = (p: PreguntaApi): PreguntaApi => ({
  ...aAbierta(p),
  opciones: lista(p.opciones),
  versiones: p.versiones ? p.versiones.map((v) => ({ ...aAbierta(v), opciones: lista(v.opciones) })) : undefined,
})
export const aBanco = (b: BancoApi): BancoApi => ({ ...b, temas: lista(b.temas), preguntas: lista(b.preguntas).map(aPregunta) })
const aGrupo = (g: GrupoDeEvaluacionApi): GrupoDeEvaluacionApi => ({
  ...g,
  nombre: g.nombre ?? null,
  tema: g.tema ?? null,
  obligatoria: g.obligatoria === true,
  preguntas: lista(g.preguntas).map((p) => ({ ...aAbierta(p), opciones: lista(p.opciones) })),
})
export const aEvaluacionTutor = (e: EvaluacionTutorApi): EvaluacionTutorApi => ({
  ...e,
  calificacionesPublicadasEn: e.calificacionesPublicadasEn ?? null,
  invalidada: e.invalidada ?? null,
  sustituyeA: e.sustituyeA ?? null,
  sustituidaPor: e.sustituidaPor ?? null,
  permisos: { ...e.permisos, invalidar: Boolean(e.permisos?.invalidar), sustituir: Boolean(e.permisos?.sustituir) },
  preguntas: lista(e.preguntas).map((p) => ({ ...aAbierta(p), opciones: lista(p.opciones) })),
  grupos: lista(e.grupos).map(aGrupo),
  avisos: lista(e.avisos),
  historial: lista(e.historial).map((h) => ({ ...h, campos: lista(h.campos) })),
  registroDisponibilidad: lista(e.registroDisponibilidad),
})
const num = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? n : 0)
const numONulo = (n: unknown): number | null => (typeof n === "number" && Number.isFinite(n) ? n : null)
const aPreguntaEstadistica = (p: PreguntaEstadisticaApi): PreguntaEstadisticaApi => ({
  ...p,
  enunciado: p.enunciado ?? "",
  origen: p.origen === "grupo" ? "grupo" : "fija",
  grupo: p.grupo ? { nombre: p.grupo.nombre ?? null, orden: num(p.grupo.orden) } : null,
  puntosPosibles: num(p.puntosPosibles),
  presentada: num(p.presentada),
  correctas: num(p.correctas),
  parciales: num(p.parciales),
  incorrectas: num(p.incorrectas),
  sinResponder: num(p.sinResponder),
  porRevisar: num(p.porRevisar),
  puntosMedios: numONulo(p.puntosMedios),
  tasaAcierto: numONulo(p.tasaAcierto),
  tasaError: numONulo(p.tasaError),
})
export const aEstadisticasEvaluacion = (r: EstadisticasEvaluacionApi): EstadisticasEvaluacionApi => ({
  ...r,
  resumen: {
    promedio: numONulo(r.resumen?.promedio),
    notaMaxima: numONulo(r.resumen?.notaMaxima),
    notaMinima: numONulo(r.resumen?.notaMinima),
    aprobados: num(r.resumen?.aprobados),
    noAprobados: num(r.resumen?.noAprobados),
    noRendidas: num(r.resumen?.noRendidas),
    calificadas: num(r.resumen?.calificadas),
    sinCalificacion: num(r.resumen?.sinCalificacion),
    provisional: r.resumen?.provisional !== false,
    esperados: num(r.resumen?.esperados),
    notaMinimaAprobacion: numONulo(r.resumen?.notaMinimaAprobacion) ?? NOTA_MINIMA_APROBACION,
  },
  preguntas: lista(r.preguntas).map(aPreguntaEstadistica),
  masErrores: lista(r.masErrores).map(aPreguntaEstadistica),
  masAciertos: lista(r.masAciertos).map(aPreguntaEstadistica),
})
export const aEvaluacionesDeAsignatura = (r: EvaluacionesDeAsignaturaApi): EvaluacionesDeAsignaturaApi => ({ ...r, evaluaciones: lista(r.evaluaciones) })
export const aEvaluacionesDeCurso = (r: EvaluacionesDeCursoApi): EvaluacionesDeCursoApi => ({ ...r, asignaturas: lista(r.asignaturas).map((a) => ({ ...a, evaluaciones: lista(a.evaluaciones) })) })
export const aIndiceEvaluaciones = (r: IndiceEvaluacionesApi): IndiceEvaluacionesApi => ({ cursos: lista(r.cursos).map((c) => ({ ...c, asignaturas: lista(c.asignaturas) })) })
export const aIntentosDeEvaluacion = (r: IntentosDeEvaluacionApi): IntentosDeEvaluacionApi => ({ ...r, intentos: lista(r.intentos) })
export const aPreguntaRevision = (p: PreguntaRevisionApi): PreguntaRevisionApi => ({
  ...p,
  elegidas: lista(p.elegidas),
  opciones: lista(p.opciones),
  texto: p.texto ?? null,
  adjuntos: lista(p.adjuntos),
  adjuntosPermitidos: aConfigAdjuntos(p.adjuntosPermitidos),
  respuestaModelo: p.respuestaModelo ?? null,
  puntosEfectivos: p.puntosEfectivos ?? null,
  puntosObtenidos: p.puntosObtenidos ?? null,
  correcta: p.correcta ?? null,
  puntuacion: p.puntuacion ?? null,
  historial: lista(p.historial),
  grupo: p.grupo ?? null,
})
export const aIntentoDetalleTutor = (r: { intento: IntentoDetalleTutorApi }): { intento: IntentoDetalleTutorApi } => ({
  intento: {
    ...r.intento,
    calificacionesPublicadas: Boolean(r.intento.calificacionesPublicadas),
    permisos: { revisar: Boolean(r.intento.permisos?.revisar) },
    calificacion: r.intento.calificacion ?? null,
    preguntas: lista(r.intento.preguntas).map(aPreguntaRevision),
  },
})

const aCalificacionEvaluacion = (c: CalificacionEvaluacionApi | null | undefined): CalificacionEvaluacionApi | null => (c ? { ...c, archivos: lista(c.archivos) } : null)
export const aCalificacionEvaluacionDetalle = (r: { calificacion: CalificacionEvaluacionDetalleApi }): { calificacion: CalificacionEvaluacionDetalleApi } => ({
  calificacion: { ...r.calificacion, archivos: lista(r.calificacion.archivos), historial: lista(r.calificacion.historial) },
})

const RESUMEN_VACIO: CalificacionesDeEvaluacionApi["resumen"] = { total: 0, sin_rendir: 0, en_curso: 0, por_revisar: 0, sin_calificar: 0, calificada: 0, no_rendida: 0 }
const aEstudianteCalificacion = (e: EstudianteCalificacionApi): EstudianteCalificacionApi => ({
  ...e,
  intentos: lista(e.intentos),
  intentoPreseleccionadoId: e.intentoPreseleccionadoId ?? null,
  hayIntentoPosterior: Boolean(e.hayIntentoPosterior),
  calificacion: aCalificacionEvaluacion(e.calificacion),
  cierreEfectivo: e.cierreEfectivo ?? null,
  plazoAbierto: Boolean(e.plazoAbierto),
})
const PERMISOS_VACIOS: CalificacionesDeEvaluacionApi["permisos"] = { calificar: false, registrarNoRendida: false, publicar: false, bloqueoPublicacion: null, avisoSoloLectura: null }
const PUBLICACION_VACIA: CalificacionesDeEvaluacionApi["publicacion"] = { calificaciones: 0, sinCalificar: 0, intentosEnCurso: 0 }
export const aCalificacionesDeEvaluacion = (r: CalificacionesDeEvaluacionApi): CalificacionesDeEvaluacionApi => ({
  ...r,
  publicadasEn: r.publicadasEn ?? null,
  permisos: { ...PERMISOS_VACIOS, ...(r.permisos ?? {}) },
  resumen: { ...RESUMEN_VACIO, ...(r.resumen ?? {}) },
  publicacion: { ...PUBLICACION_VACIA, ...(r.publicacion ?? {}) },
  evaluacion: r.evaluacion ? { ...r.evaluacion, invalidada: r.evaluacion.invalidada ?? null } : r.evaluacion,
  estudiantes: lista(r.estudiantes).map(aEstudianteCalificacion),
})
export const aResultadoNoRendida = (r: ResultadoNoRendidaApi): ResultadoNoRendidaApi => ({ ...r, calificaciones: aCalificacionesDeEvaluacion(r.calificaciones) })
export const aPorRevisar = (r: PorRevisarApi): PorRevisarApi => ({ entregas: aEntregasPorRevisar(r).entregas, evaluaciones: lista(r.evaluaciones) })

const aPlazoEstudiante = (e: ResumenEstudianteApi) => ({
  nota: e.nota ?? null,
  plazoExtendido: Boolean(e.plazoExtendido),
  cierreOriginal: e.cierreOriginal ?? null,
  tiempoAdicional: num(e.tiempoAdicional),
  invalidada: e.invalidada ?? null,
})
export const aMisEvaluaciones = (r: MisEvaluacionesApi): MisEvaluacionesApi => ({ cursos: lista(r.cursos).map((c) => ({ ...c, evaluaciones: lista(c.evaluaciones).map((e) => ({ ...e, ...aPlazoEstudiante(e) })) })) })
export const aEvaluacionEstudiante = (e: EvaluacionEstudianteApi): EvaluacionEstudianteApi => ({
  ...e,
  ...aPlazoEstudiante(e),
  intentos: lista(e.intentos),
  calificacion: e.calificacion ? { ...e.calificacion, archivos: lista(e.calificacion.archivos) } : null,
})
export const aIntentoEstudiante = (i: IntentoEstudianteApi): IntentoEstudianteApi => ({
  ...i,
  revision: i.revision ?? { respuestas: false, aciertos: false, correctas: false },
  resultado: i.resultado ?? null,
  preguntas: lista(i.preguntas).map((p) => ({
    ...p,
    opciones: lista(p.opciones),
    ...(p.adjuntosPermitidos !== undefined ? { adjuntosPermitidos: aConfigAdjuntos(p.adjuntosPermitidos) } : {}),
    ...(p.respuesta ? { respuesta: { ...p.respuesta, opcionIds: lista(p.respuesta.opcionIds), texto: p.respuesta.texto ?? null, adjuntos: lista(p.respuesta.adjuntos) } } : {}),
  })),
})
export const aAdjuntosRespuesta = (r: AdjuntosRespuestaApi): AdjuntosRespuestaApi => ({ ...r, adjuntos: lista(r.adjuntos) })
export const aVistaIntento = <T extends { intento: IntentoEstudianteApi }>(r: T): T => ({ ...r, intento: aIntentoEstudiante(r.intento) })

// ------------------------------------------------------------------ etiquetas
export const etiquetaTipo: Record<TipoPreguntaApi, string> = {
  seleccion_unica: "Selección única",
  seleccion_multiple: "Selección múltiple",
  verdadero_falso: "Verdadero o falso",
  respuesta_corta: "Respuesta corta",
  respuesta_larga: "Respuesta larga",
}
export const etiquetaNavegacion: Record<NavegacionApi, string> = { libre: "Libre", secuencial: "Secuencial" }
export const etiquetaMomento: Record<MomentoRevisionApi, string> = {
  al_enviar: "Al enviar cada intento",
  al_cierre: "Cuando cierre la evaluación",
  al_publicar: "Cuando se publiquen las calificaciones",
  nunca: "Nunca",
}
export const MOMENTOS: MomentoRevisionApi[] = ["al_enviar", "al_cierre", "al_publicar", "nunca"]
/** Tipos que ofrece el editor del banco: los cerrados (con opciones) y las abiertas. */
export const TIPOS_PREGUNTA: TipoPreguntaApi[] = ["seleccion_unica", "seleccion_multiple", "verdadero_falso", "respuesta_corta", "respuesta_larga"]
export const TIPOS_ABIERTOS: TipoPreguntaApi[] = ["respuesta_corta", "respuesta_larga"]
export const esAbierta = (tipo: TipoPreguntaApi) => tipo === "respuesta_corta" || tipo === "respuesta_larga"

export const etiquetaEstadoCalificacion: Record<EstadoCalificacionEstudiante, string> = {
  sin_rendir: "Sin rendir",
  en_curso: "Intento en curso",
  por_revisar: "Por revisar",
  sin_calificar: "Sin calificar",
  calificada: "Calificada",
  no_rendida: "No rendida",
}

/** Por qué no se pueden publicar hoy las calificaciones (D-197, D-211, D-212). */
export const etiquetaBloqueoPublicacion: Record<BloqueoPublicacion, string> = {
  "no-publicada": "La evaluación no está publicada.",
  "ya-publicadas": "Las calificaciones ya están publicadas.",
  "evaluacion-no-cerrada": "Las calificaciones se publican cuando la evaluación ya cerró.",
  "solicitudes-plazo-pendientes": "Hay solicitudes de plazo pendientes: cancela las tuyas o espera a que coordinación las resuelva antes de publicar.",
  "plazos-individuales-abiertos": "Algún estudiante todavía tiene su plazo abierto: espera a que llegue su cierre.",
  "intentos-en-curso": "Hay intentos en curso: espera a que terminen o se cierren solos.",
  "estudiantes-sin-calificar": "Faltan estudiantes por calificar: confirma su intento que cuenta antes de publicar.",
  "sin-calificaciones": "Todavía no hay calificaciones que publicar.",
}

/** Motivos de la bandeja «Por revisar» para las evaluaciones (D-216). */
export const etiquetaMotivoPorRevisar: Record<MotivoPorRevisar, string> = {
  "abiertas-sin-revisar": "Preguntas abiertas por revisar",
  "sin-calificar": "Sin calificar",
  "sin-rendir": "No rindió",
  "intento-posterior": "Intento posterior al que cuenta",
}

/** Tipo de cada cambio del historial de una puntuación (D-194, D-199). */
export const etiquetaTipoPuntuacion: Record<PuntuacionApi["tipo"], string> = { revision: "Revisión", ajuste: "Ajuste" }

/** Quién o qué cerró el intento. «Sistema» no es un envío del estudiante (D-207). */
export const etiquetaOrigenFin: Record<OrigenFinApi, string> = {
  estudiante: "Enviado por el estudiante",
  tiempo: "Se cerró al agotarse el tiempo",
  cierre_general: "Se cerró al terminar la evaluación",
  sistema: "Cerrado por el sistema (el curso cambió de estado)",
  invalidacion: "Cerrado al invalidar la evaluación",
}
export const etiquetaOrigenFinEstudiante: Record<OrigenFinApi, string> = {
  estudiante: "Lo enviaste tú",
  tiempo: "Se cerró al agotarse el tiempo",
  cierre_general: "Se cerró al terminar la evaluación",
  sistema: "Se cerró porque el curso cambió de estado",
  invalidacion: "Se cerró porque la evaluación fue invalidada",
}

const MOTIVOS_SIN_INICIO: Record<MotivoSinInicioApi, string> = {
  borrador: "La evaluación todavía no está publicada.",
  programada: "La evaluación aún no abre.",
  cerrada: "La evaluación ya cerró.",
  "curso-no-iniciado": "El curso aún no ha comenzado: todavía no se puede rendir.",
  "curso-solo-lectura": "Con el curso en este estado las evaluaciones son de solo consulta.",
  "intentos-agotados": "Ya usaste todos los intentos permitidos.",
  invalidada: "La evaluación fue invalidada: ya no se puede rendir.",
}
export const textoMotivoSinInicio = (m: MotivoSinInicioApi | null): string | null => (m ? (MOTIVOS_SIN_INICIO[m] ?? null) : null)

export function textoDuracion(minutos: number): string {
  if (minutos < 60) return `${minutos} min`
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

export const textoIntentos = (usados: number, maximos: number) => `${usados} de ${maximos} ${maximos === 1 ? "intento" : "intentos"}`
export const textoPuntos = (n: number) => n.toLocaleString(LOCALE, { maximumFractionDigits: 2 })
export const textoNota = (n: number) => n.toLocaleString(LOCALE, { maximumFractionDigits: 2 })

// ------------------------------------------------------------------ enlaces de descarga (fase B)
export const urlDescargaRespuesta = (intentoId: string, archivoId: string) => `/descargas/evaluaciones/intentos/${encodeURIComponent(intentoId)}/${encodeURIComponent(archivoId)}`
export const urlDescargaRetroalimentacionEvaluacion = (calificacionId: string, archivoId: string) => `/descargas/evaluaciones/calificaciones/${encodeURIComponent(calificacionId)}/${encodeURIComponent(archivoId)}`

// ------------------------------------------------------------------ respuestas abiertas y puntuación manual (fase B)
/** Longitud como la cuenta el servidor: puntos de código (un emoji cuenta 1), después de recortar los espacios de los extremos. */
export const longitudTexto = (texto: string): number => Array.from(texto.trim()).length

/** D-210: respuesta corta hasta 500 caracteres y larga hasta 20.000. */
export const maximoDeTexto = (tipo: TipoPreguntaApi): number => (tipo === "respuesta_corta" ? MAX_TEXTO_CORTA : MAX_TEXTO_LARGA)

/**
 * ¿La puntuación manual de una pregunta exige motivo? Cerrada (ajuste): siempre (D-199). Abierta sin responder: siempre (D-223).
 * Abierta respondida: solo con las calificaciones ya publicadas (D-197). El backend lo vuelve a exigir.
 */
export function exigeMotivoPuntuacion(tipo: TipoPreguntaApi, respondida: boolean, calificacionesPublicadas: boolean): boolean {
  if (!esAbierta(tipo)) return true
  if (!respondida) return true
  return calificacionesPublicadas === true
}

/** Lee puntos manuales escritos con coma o punto: de 0 al máximo de la pregunta, con hasta 2 decimales. `null` si no son válidos. */
export function leerPuntosManuales(texto: string, maximo: number): number | null {
  const limpio = texto.trim().replace(",", ".")
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(limpio)) return null
  const n = Number(limpio)
  return Math.round(n * 100) <= Math.round(maximo * 100) ? n : null
}

// ------------------------------------------------------------------ banco: validación del editor de preguntas
export interface DatosPregunta {
  tipo: TipoPreguntaApi
  enunciado: string
  temaId: string | null
  /** Selección única o múltiple: de 2 a 10 opciones. Verdadero/falso no lleva opciones. */
  opciones: { texto: string; correcta: boolean }[]
  /** Solo verdadero o falso: cuál es la respuesta correcta. */
  verdadera: boolean | null
  /** Solo las abiertas (D-209): lo que admite adjuntar; `null` o ausente = no admite. */
  adjuntos?: ConfigAdjuntosApi | null
  /** Solo las abiertas (D-214): opcional, hasta 5000 caracteres. */
  respuestaModelo?: string | null
  motivo?: string | null
}

/** Formatos que puede admitir una abierta (D-137, sin ZIP), en minúsculas y sin punto, como los valida el backend. */
export const FORMATOS_ADJUNTO: string[] = EXTENSIONES_ENTREGA.map((e) => e.slice(1))

/** Un problema del formulario: el campo al que pertenece (para `aria-invalid`) y el mensaje. */
export interface Problema {
  campo: string
  mensaje: string
}
const p = (campo: string, mensaje: string): Problema => ({ campo, mensaje })

/** Primer problema del editor de preguntas, o `null`. Es la misma comprobación del backend (banco.service) y de la base. */
export function revisarPregunta(d: unknown): Problema | null {
  if (!d || typeof d !== "object") return p("enunciado", "Los datos de la pregunta no son válidos.")
  const x = d as Partial<DatosPregunta>
  if (!x.tipo || !TIPOS_PREGUNTA.includes(x.tipo)) return p("tipo", "Elige el tipo de pregunta.")
  if (typeof x.enunciado !== "string" || x.enunciado.trim().length === 0) return p("enunciado", "Escribe el enunciado.")
  if (x.enunciado.trim().length > MAX_ENUNCIADO) return p("enunciado", `El enunciado admite hasta ${MAX_ENUNCIADO.toLocaleString(LOCALE)} caracteres.`)
  if (x.motivo != null && x.motivo !== "" && !motivoValido(x.motivo)) return p("motivo", "El motivo debe tener de 3 a 500 caracteres.")
  const opciones = Array.isArray(x.opciones) ? x.opciones : []
  if (esAbierta(x.tipo)) {
    if (opciones.length > 0) return p("opciones", "Una pregunta abierta no lleva opciones.")
    if (typeof x.verdadera === "boolean") return p("verdadera", "Solo las preguntas de verdadero o falso usan «verdadera».")
    if (x.respuestaModelo != null && (typeof x.respuestaModelo !== "string" || longitudTexto(x.respuestaModelo) > MAX_RESPUESTA_MODELO)) return p("respuestaModelo", `La respuesta modelo admite hasta ${MAX_RESPUESTA_MODELO.toLocaleString(LOCALE)} caracteres.`)
    return x.adjuntos == null ? null : revisarAdjuntos(x.adjuntos)
  }
  if (x.adjuntos != null || x.respuestaModelo != null) return p("adjuntos", "Solo las preguntas abiertas admiten adjuntos y respuesta modelo.")
  if (x.tipo === "verdadero_falso") {
    if (opciones.length > 0) return p("opciones", "Una pregunta de verdadero o falso no lleva opciones.")
    if (typeof x.verdadera !== "boolean") return p("verdadera", "Indica si la afirmación es verdadera o falsa.")
    return null
  }
  if (typeof x.verdadera === "boolean") return p("verdadera", "Solo las preguntas de verdadero o falso usan «verdadera».")
  if (opciones.length < MIN_OPCIONES) return p("opciones", `Una pregunta de selección necesita al menos ${MIN_OPCIONES} opciones.`)
  if (opciones.length > MAX_OPCIONES) return p("opciones", `Una pregunta admite como mucho ${MAX_OPCIONES} opciones.`)
  if (opciones.some((o) => typeof o?.texto !== "string" || o.texto.trim().length === 0)) return p("opciones", "Cada opción necesita texto.")
  if (opciones.some((o) => o.texto.trim().length > MAX_TEXTO_OPCION)) return p("opciones", `Cada opción admite hasta ${MAX_TEXTO_OPCION.toLocaleString(LOCALE)} caracteres.`)
  if (new Set(opciones.map((o) => o.texto.trim().toLowerCase())).size !== opciones.length) return p("opciones", "Las opciones no pueden repetirse.")
  const correctas = opciones.filter((o) => o.correcta === true).length
  if (x.tipo === "seleccion_unica" && correctas !== 1) return p("opciones", "Marca exactamente una opción como correcta.")
  if (x.tipo === "seleccion_multiple" && correctas < 1) return p("opciones", "Marca al menos una opción como correcta.")
  return null
}

/** Adjuntos de una abierta (D-209): al menos un formato de la lista, de 1 a 20 MB y de 1 a 5 archivos. */
export function revisarAdjuntos(a: unknown): Problema | null {
  const x = (a && typeof a === "object" ? a : {}) as Partial<ConfigAdjuntosApi>
  const formatos = Array.isArray(x.formatos) ? x.formatos : []
  if (formatos.length === 0) return p("adjuntos", "Elige al menos un formato de archivo.")
  if (formatos.some((f) => typeof f !== "string" || !FORMATOS_ADJUNTO.includes(f))) return p("adjuntos", "Algún formato no está admitido.")
  if (typeof x.tamanoMaximoMb !== "number" || !Number.isInteger(x.tamanoMaximoMb) || x.tamanoMaximoMb < MIN_TAMANO_ADJUNTO_MB || x.tamanoMaximoMb > MAX_TAMANO_ADJUNTO_MB) return p("tamanoMaximoMb", `El tamaño máximo va de ${MIN_TAMANO_ADJUNTO_MB} a ${MAX_TAMANO_ADJUNTO_MB} MB.`)
  if (typeof x.maxArchivos !== "number" || !Number.isInteger(x.maxArchivos) || x.maxArchivos < 1 || x.maxArchivos > MAX_ADJUNTOS_RESPUESTA) return p("maxArchivos", `La cantidad de archivos va de 1 a ${MAX_ADJUNTOS_RESPUESTA}.`)
  return null
}

export const validarPregunta = (d: unknown): string | null => revisarPregunta(d)?.mensaje ?? null

/** Cuerpo que se envía al backend: lo vacío se normaliza y verdadero/falso va solo con `verdadera`. */
export function cuerpoPregunta(d: DatosPregunta) {
  const motivo = d.motivo?.trim()
  return {
    tipo: d.tipo,
    enunciado: d.enunciado.trim(),
    temaId: d.temaId || null,
    ...(esAbierta(d.tipo)
      ? {
          adjuntos: d.adjuntos ? { formatos: FORMATOS_ADJUNTO.filter((f) => d.adjuntos?.formatos.includes(f)), tamanoMaximoMb: d.adjuntos.tamanoMaximoMb, maxArchivos: d.adjuntos.maxArchivos } : null,
          respuestaModelo: d.respuestaModelo?.trim() || null,
        }
      : d.tipo === "verdadero_falso"
        ? { verdadera: d.verdadera === true }
        : { opciones: d.opciones.map((o) => ({ texto: o.texto.trim(), correcta: o.correcta })) }),
    ...(motivo ? { motivo } : {}),
  }
}

/** Verdadero/falso se edita con «verdadera»: para precargar el editor desde una pregunta existente. */
export function verdaderaDe(p: Pick<PreguntaApi, "tipo" | "opciones">): boolean | null {
  if (p.tipo !== "verdadero_falso") return null
  return p.opciones.find((o) => o.correcta)?.texto === "Verdadero"
}

// ------------------------------------------------------------------ invalidación (D-250…D-252)
export const MOTIVO_INVALIDACION_MIN = 3
export const MOTIVO_INVALIDACION_MAX = 2000
/** El motivo de la invalidación es obligatorio: de 3 a 2000 caracteres. Nulo si es válido. */
export function validarMotivoInvalidacion(motivo: unknown): string | null {
  const n = typeof motivo === "string" ? motivo.trim().length : 0
  return n >= MOTIVO_INVALIDACION_MIN && n <= MOTIVO_INVALIDACION_MAX ? null : `Escribe el motivo de la invalidación (de ${MOTIVO_INVALIDACION_MIN} a ${MOTIVO_INVALIDACION_MAX} caracteres).`
}

// ------------------------------------------------------------------ evaluación: validación del formulario
export interface DatosEvaluacion {
  /** D-253: id de la evaluación invalidada a la que sustituye (solo al crear). */
  sustituyeAId?: string
  titulo: string
  instrucciones: string | null
  /** AAAA-MM-DDTHH:mm, hora de Ecuador, sin desfase. */
  fechaPublicacion: string
  fechaApertura: string
  fechaCierre: string
  duracionMinutos: number
  intentosMaximos: number
  navegacion: NavegacionApi
  ordenAleatorioPreguntas: boolean
  ordenAleatorioOpciones: boolean
  verRespuestas: MomentoRevisionApi
  verAciertos: MomentoRevisionApi
  verCorrectas: MomentoRevisionApi
  motivo?: string | null
}

const entero = (n: unknown, min: number, max: number) => typeof n === "number" && Number.isInteger(n) && n >= min && n <= max

export function revisarDatosEvaluacion(d: unknown, exigirMotivo: boolean): Problema | null {
  if (!d || typeof d !== "object") return p("titulo", "Los datos de la evaluación no son válidos.")
  const x = d as Record<string, unknown>
  if (typeof x.titulo !== "string" || x.titulo.trim().length === 0) return p("titulo", "Escribe el título.")
  if (x.titulo.trim().length > MAX_TITULO) return p("titulo", `El título admite hasta ${MAX_TITULO} caracteres.`)
  if (x.instrucciones != null && (typeof x.instrucciones !== "string" || x.instrucciones.length > MAX_INSTRUCCIONES)) return p("instrucciones", `Las instrucciones admiten hasta ${MAX_INSTRUCCIONES.toLocaleString(LOCALE)} caracteres.`)
  if (!esFechaHoraLocal(x.fechaPublicacion)) return p("fechaPublicacion", "Elige la fecha y la hora de publicación.")
  if (!esFechaHoraLocal(x.fechaApertura)) return p("fechaApertura", "Elige la fecha y la hora de apertura.")
  if (!esFechaHoraLocal(x.fechaCierre)) return p("fechaCierre", "Elige la fecha y la hora de cierre.")
  if (x.fechaApertura < x.fechaPublicacion) return p("fechaApertura", "La apertura no puede ser anterior a la publicación.")
  if (x.fechaCierre <= x.fechaApertura) return p("fechaCierre", "El cierre debe ser posterior a la apertura.")
  if (!entero(x.duracionMinutos, 1, MAX_DURACION_MINUTOS)) return p("duracionMinutos", `La duración va de 1 a ${MAX_DURACION_MINUTOS} minutos.`)
  if (!entero(x.intentosMaximos, 1, MAX_INTENTOS)) return p("intentosMaximos", `Los intentos van de 1 a ${MAX_INTENTOS}.`)
  if (x.navegacion !== "libre" && x.navegacion !== "secuencial") return p("navegacion", "Elige la navegación.")
  if (typeof x.ordenAleatorioPreguntas !== "boolean" || typeof x.ordenAleatorioOpciones !== "boolean") return p("ordenAleatorioPreguntas", "Indica si el orden es aleatorio.")
  for (const campo of ["verRespuestas", "verAciertos", "verCorrectas"]) if (!MOMENTOS.includes(x[campo] as MomentoRevisionApi)) return p(campo, "Elige cuándo ve el estudiante su revisión.")
  if (exigirMotivo && !motivoValido(x.motivo)) return p("motivo", "Escribe el motivo del cambio (de 3 a 500 caracteres).")
  if (!exigirMotivo && x.motivo != null && x.motivo !== "" && !motivoValido(x.motivo)) return p("motivo", "El motivo debe tener de 3 a 500 caracteres.")
  return null
}

export const validarDatosEvaluacion = (d: unknown, exigirMotivo: boolean): string | null => revisarDatosEvaluacion(d, exigirMotivo)?.mensaje ?? null

/** Cuerpo nuevo de «definir preguntas» (D-233…D-244): fijas y grupos al azar en un solo orden. */
export type ElementoEvaluacion =
  | { tipo: "pregunta"; preguntaId: string; puntos: number; obligatoria: boolean }
  | { tipo: "grupo"; nombre?: string; temaId?: string; preguntaIds?: string[]; cantidad: number; puntos: number; obligatoria: boolean }

export const MAX_NOMBRE_GRUPO = 100
export const MAX_PREGUNTAS_EN_GRUPOS = 300

/** Lo que ve el estudiante: las fijas más lo que sortea cada grupo. */
export const totalVisto = (elementos: ElementoEvaluacion[]) => elementos.reduce((a, e) => a + (e.tipo === "grupo" ? e.cantidad : 1), 0)

/** Validación de la lista completa en el cliente (el backend la repite). Las listas por tema no pueden contarse aquí: las valida el servidor. */
export function validarElementosEvaluacion(elementos: unknown, exigirMotivo: boolean, motivo?: unknown): string | null {
  if (!Array.isArray(elementos)) return "La lista de preguntas no es válida."
  const ids = new Set<string>()
  let vistas = 0
  let enGrupos = 0
  for (const e of elementos as Partial<ElementoEvaluacion & { preguntaId: string }>[]) {
    if (e?.tipo !== "pregunta" && e?.tipo !== "grupo") return "Uno de los elementos no es válido."
    if (!puntosValidos(e.puntos)) return "Los puntos van de 0,01 a 9.999,99, con hasta 2 decimales."
    if (e.obligatoria != null && typeof e.obligatoria !== "boolean") return "La obligatoriedad no es válida."
    if (e.tipo === "pregunta") {
      if (!idValido(e.preguntaId)) return "Una de las preguntas no es válida."
      if (ids.has(e.preguntaId)) return "Una pregunta no puede aparecer dos veces en la evaluación."
      ids.add(e.preguntaId)
      vistas += 1
      continue
    }
    const g = e as Extract<ElementoEvaluacion, { tipo: "grupo" }>
    if (g.nombre !== undefined && (typeof g.nombre !== "string" || Array.from(g.nombre).length > MAX_NOMBRE_GRUPO)) return `El nombre del grupo admite hasta ${MAX_NOMBRE_GRUPO} caracteres.`
    if (g.temaId === undefined && g.preguntaIds === undefined) return "Cada grupo necesita un tema del banco o preguntas elegidas."
    if (g.temaId !== undefined && !idValido(g.temaId)) return "El tema de un grupo no es válido."
    if (!Number.isInteger(g.cantidad) || g.cantidad < 1 || g.cantidad > MAX_PREGUNTAS_EVALUACION) return `Un grupo sortea de 1 a ${MAX_PREGUNTAS_EVALUACION} preguntas.`
    if (g.preguntaIds !== undefined) {
      if (!Array.isArray(g.preguntaIds) || g.preguntaIds.length === 0 || !g.preguntaIds.every(idValido)) return "Las preguntas de un grupo no son válidas."
      if (g.cantidad > g.preguntaIds.length) return "Un grupo no puede sortear más preguntas de las que tiene."
      for (const id of g.preguntaIds) {
        if (ids.has(id)) return "Una pregunta no puede aparecer dos veces en la evaluación."
        ids.add(id)
      }
      enGrupos += g.preguntaIds.length
    }
    vistas += g.cantidad
  }
  if (vistas > MAX_PREGUNTAS_EVALUACION) return `Lo que ve el estudiante (fijas más las que sortean los grupos) admite como mucho ${MAX_PREGUNTAS_EVALUACION} preguntas.`
  if (enGrupos > MAX_PREGUNTAS_EN_GRUPOS) return `Entre todos los grupos puede haber como mucho ${MAX_PREGUNTAS_EN_GRUPOS} preguntas.`
  if (exigirMotivo && !motivoValido(motivo)) return "Escribe el motivo del cambio (de 3 a 500 caracteres)."
  return null
}

export function puntosValidos(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0.01 && n <= MAX_PUNTOS && Math.abs(Math.round(n * 100) - n * 100) < 1e-6
}

/** Lee puntos escritos con coma o punto («2,5»); `null` si no son válidos. */
export function leerPuntos(texto: string): number | null {
  const limpio = texto.trim().replace(",", ".")
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(limpio)) return null
  const n = Number(limpio)
  return puntosValidos(n) ? n : null
}

/** Suma en centésimas: sin errores de coma flotante. */
export const sumarPuntos = (valores: number[]) => valores.reduce((a, v) => a + Math.round(v * 100), 0) / 100

// ------------------------------------------------------------------ temporizador de la rendición (D-192: manda el reloj del servidor)
/**
 * Desfase entre el reloj del servidor y el del navegador: `servidor ≈ navegador + desfase`. Se calcula con el `ahora` que
 * devuelve el servidor y el reloj local en el momento de recibir la respuesta.
 */
export function desfaseServidor(ahoraServidorIso: string, relojLocalMs: number): number {
  const servidor = Date.parse(ahoraServidorIso)
  return Number.isFinite(servidor) ? servidor - relojLocalMs : 0
}

/**
 * Desfase calculado con un viaje de ida y vuelta: el servidor leyó su reloj hacia la mitad del viaje, así que se compara con el
 * punto medio entre el inicio y el fin de la petición (y no con el instante en que llegó la respuesta).
 */
export function desfaseConViaje(ahoraServidorIso: string, inicioMs: number, finMs: number): number {
  return desfaseServidor(ahoraServidorIso, (inicioMs + finMs) / 2)
}

/** Espera antes de volver a consultar el cierre del intento tras `fallos` fallos seguidos: 2, 4 y 8 s (tope). */
export function esperaReintentoMs(fallos: number): number {
  return Math.min(8, 2 ** Math.max(1, fallos)) * 1000
}

/** Segundos que faltan para el límite, según el reloj del servidor (redondeado hacia arriba; nunca negativo). */
export function segundosRestantes(limiteIso: string, desfaseMs: number, relojLocalMs: number): number {
  const limite = Date.parse(limiteIso)
  if (!Number.isFinite(limite)) return 0
  return Math.max(0, Math.ceil((limite - (relojLocalMs + desfaseMs)) / 1000))
}

/** «MM:SS», o «H:MM:SS» si pasa de una hora. */
export function formatoTemporizador(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const dos = (n: number) => String(n).padStart(2, "0")
  return h > 0 ? `${h}:${dos(m)}:${dos(r)}` : `${dos(m)}:${dos(r)}`
}

/**
 * Umbral de aviso que se cruzó entre dos lecturas (el mayor, si se cruzaron varios por una pestaña dormida), o `null`.
 * El lector de pantalla solo oye estos avisos, no cada segundo.
 */
export function umbralCruzado(anterior: number, actual: number, umbrales: readonly number[] = UMBRALES_ANUNCIO): number | null {
  const cruzados = umbrales.filter((u) => anterior > u && actual <= u)
  return cruzados.length ? Math.max(...cruzados) : null
}

export function textoAnuncioTiempo(umbral: number): string {
  const minutos = Math.round(umbral / 60)
  return minutos === 1 ? "Queda 1 minuto." : `Quedan ${minutos} minutos.`
}

/** Texto para lectores de pantalla del tiempo restante, p. ej. «12 minutos y 5 segundos». */
export function textoTiempoRestante(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const partes = [h ? `${h} ${h === 1 ? "hora" : "horas"}` : "", m ? `${m} ${m === 1 ? "minuto" : "minutos"}` : "", r || s === 0 ? `${r} ${r === 1 ? "segundo" : "segundos"}` : ""].filter(Boolean)
  return partes.join(" y ")
}

const horaEc = new Intl.DateTimeFormat(LOCALE, { timeZone: ZONA_HORARIA, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })

/** «HH:mm:ss» de un instante, en hora de Ecuador (para «Guardado a las…»). */
export const horaLegible = (iso: string) => horaEc.format(new Date(iso))

// ------------------------------------------------------------------ rendición: guardado y envío
export type Respuestas = Record<string, string[]>

/** Preguntas cuya respuesta local difiere de la última guardada: son las que hay que enviar al guardar. */
export function preguntasPorGuardar(locales: Respuestas, guardadas: Respuestas): string[] {
  const igual = (a: string[] = [], b: string[] = []) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i])
  return Object.keys(locales).filter((id) => !igual(locales[id], guardadas[id]))
}

/** Textos de las abiertas por pregunta. */
export type Textos = Record<string, string>

/** El servidor recorta los espacios de los extremos: con ese texto se compara y se envía. */
export const normalizarTexto = (texto: string): string => texto.trim()

/** Preguntas abiertas cuyo texto local (ya normalizado) difiere del último guardado: son las que hay que enviar. */
export function textosPorGuardar(locales: Textos, guardados: Textos): string[] {
  return Object.keys(locales).filter((id) => normalizarTexto(locales[id] ?? "") !== normalizarTexto(guardados[id] ?? ""))
}

/**
 * Textos que se pueden enviar ahora: los cambiados que no superan el máximo de su pregunta (el contador ya avisa del exceso).
 * Un texto inválido no debe impedir que se guarden los demás. `invalidos` son los que se quedan sin enviar.
 */
export function textosEnviables(locales: Textos, guardados: Textos, maximoDe: (id: string) => number): { enviables: string[]; invalidos: string[] } {
  const pendientes = textosPorGuardar(locales, guardados)
  const invalidos = pendientes.filter((id) => longitudTexto(locales[id] ?? "") > maximoDe(id))
  return { enviables: pendientes.filter((id) => !invalidos.includes(id)), invalidos }
}

/** Códigos de error que indican que la pregunta ya no existe o no está disponible: se adopta lo del servidor y no se reintenta. */
export const CODIGOS_PREGUNTA_NO_DISPONIBLE = ["pregunta-no-disponible", "no-encontrado"] as const
export const preguntaNoDisponible = (codigo?: string) => codigo !== undefined && (CODIGOS_PREGUNTA_NO_DISPONIBLE as readonly string[]).includes(codigo)

/** Qué debe mostrar el estado de guardado cuando termina un guardado correcto: si quedan cambios locales, «pendiente». */
export function faseTrasGuardar(locales: Respuestas, guardadas: Respuestas, textosLocales: Textos = {}, textosGuardados: Textos = {}): "pendiente" | "guardado" {
  return preguntasPorGuardar(locales, guardadas).length > 0 || textosPorGuardar(textosLocales, textosGuardados).length > 0 ? "pendiente" : "guardado"
}

/** Silencio que debe pasar tras la última tecla antes de guardar el texto de una abierta (D-228). */
export const MS_GUARDADO_TEXTO = 2000

/** «10 MB» (tamaños de los límites, en MB enteros). */
export const tamanoLegibleMb = (mb: number): string => `${mb.toLocaleString(LOCALE)} MB`

/** ¿Cumple el archivo los límites de la pregunta? Devuelve el mensaje del problema o `null`; el servidor vuelve a comprobarlo. */
export function problemaDeAdjunto(a: { name: string; size: number }, config: ConfigAdjuntosApi, vigentes: number): string | null {
  const punto = a.name.lastIndexOf(".")
  const formato = punto > 0 ? a.name.slice(punto + 1).toLowerCase() : ""
  if (!config.formatos.includes(formato)) return `«${a.name}» no es un formato admitido. Usa ${config.formatos.map((f) => f.toUpperCase()).join(", ")}.`
  if (a.size <= 0) return `«${a.name}» está vacío.`
  if (a.size > config.tamanoMaximoMb * 1024 * 1024) return `«${a.name}» supera el máximo de ${config.tamanoMaximoMb} MB.`
  if (vigentes >= config.maxArchivos) return `Ya adjuntaste el máximo de ${config.maxArchivos} ${config.maxArchivos === 1 ? "archivo" : "archivos"}.`
  return null
}

export interface ResumenEnvio {
  total: number
  respondidas: number
  sinResponder: number
  /** D-208: preguntas que el estudiante no llegó a ver (navegación secuencial); valen 0. */
  sinVer: number
  /** Posiciones (orden mostrado) de las obligatorias sin responder: bloquean el envío manual. */
  obligatoriasSinResponder: number[]
  puedeEnviar: boolean
}

/**
 * Lo que el diálogo de envío le dice al estudiante. Sale de la vista del servidor con todo guardado: el total y las respondidas
 * cuentan todas las preguntas; las obligatorias solo las que la vista trae (en la navegación secuencial las anteriores ya se pasaron).
 */
export function resumenEnvio(intento: Pick<IntentoEstudianteApi, "totalPreguntas" | "respondidas" | "preguntas"> & Partial<Pick<IntentoEstudianteApi, "navegacion" | "preguntaActual">>): ResumenEnvio {
  const obligatoriasSinResponder = intento.preguntas.filter((p) => p.obligatoria && !p.respondida).map((p) => p.orden)
  const respondidas = Math.min(intento.respondidas, intento.totalPreguntas)
  const sinVer = intento.navegacion === "secuencial" && intento.preguntaActual != null ? Math.max(0, intento.totalPreguntas - intento.preguntaActual) : 0
  return { total: intento.totalPreguntas, respondidas, sinResponder: intento.totalPreguntas - respondidas, sinVer, obligatoriasSinResponder, puedeEnviar: obligatoriasSinResponder.length === 0 }
}

export function textoResumenEnvio(r: ResumenEnvio): string {
  const p = (n: number, s: string, pl: string) => `${n} ${n === 1 ? s : pl}`
  return `${p(r.respondidas, "pregunta respondida", "preguntas respondidas")} y ${p(r.sinResponder, "sin responder", "sin responder")} de ${r.total}.`
}

// ------------------------------------------------------------------ mensajes de error
const MENSAJES_ERROR: Record<string, string> = {
  // 409 del cierre de calificaciones (§12.5)
  "asignatura-cerrada": "Las calificaciones de esta asignatura están cerradas: no se pueden cambiar calificaciones, ponderaciones ni plazos. La administración puede reabrirlas.",
  // 400
  "fecha-invalida": "La fecha y la hora no son válidas. Elígelas con el selector.",
  "fechas-incoherentes": "Las fechas no son coherentes: la apertura no puede ser anterior a la publicación y el cierre debe ser posterior a la apertura.",
  "titulo-vacio": "Escribe el título.",
  "nombre-vacio": "Escribe el nombre del tema.",
  "enunciado-vacio": "Escribe el enunciado.",
  "motivo-obligatorio": "Escribe el motivo del cambio (de 3 a 500 caracteres).",
  "opciones-no-admitidas": "Una pregunta de verdadero o falso no lleva opciones.",
  "respuesta-requerida": "Indica si la afirmación es verdadera o falsa.",
  "opciones-insuficientes": `Una pregunta de selección necesita al menos ${MIN_OPCIONES} opciones.`,
  "opciones-excedidas": `Una pregunta admite como mucho ${MAX_OPCIONES} opciones.`,
  "opcion-vacia": "Cada opción necesita texto.",
  "opciones-repetidas": "Las opciones no pueden repetirse.",
  "correcta-unica": "Marca exactamente una opción como correcta.",
  "correctas-requeridas": "Marca al menos una opción como correcta.",
  "misma-asignatura": "Copia preguntas de OTRA asignatura: las de esta ya están en el banco.",
  "demasiadas-preguntas": `Lo que ve el estudiante (fijas más las que sortean los grupos) admite como mucho ${MAX_PREGUNTAS_EVALUACION} preguntas.`,
  "pregunta-repetida": "Una pregunta no puede aparecer dos veces en la evaluación.",
  "pregunta-invalida": "Una de las preguntas ya no existe o no es de esta asignatura. Actualiza la página.",
  "tema-invalido": "El tema no existe o no es de esta asignatura. Actualiza la página.",
  "elementos-requeridos": "La lista de la evaluación no es válida. Actualiza la página.",
  "elementos-ambiguos": "La lista de la evaluación no es válida. Actualiza la página.",
  "elemento-invalido": "Alguno de los elementos de la lista no es válido. Revisa los puntos y las cantidades.",
  "grupo-sin-origen": "Cada grupo al azar necesita un tema del banco o preguntas elegidas.",
  "grupo-cantidad-invalida": "Un grupo sortea de 1 a 100 preguntas.",
  "grupo-insuficiente": "Un grupo no puede sortear más preguntas de las que tiene. Revisa la cantidad de cada grupo.",
  "demasiadas-en-grupos": "Entre todos los grupos puede haber como mucho 300 preguntas.",
  "opciones-invalidas": "Alguna de las opciones no es válida para esta pregunta. Actualiza la página.",
  "cierre-pasado": "El cierre ya pasó: corrige las fechas antes de publicar.",
  "sustituta-invalida": "La evaluación que se quiere sustituir no existe en esta asignatura. Actualiza la página.",
  // 404
  "no-encontrado": "El elemento ya no existe o no está a tu alcance. Actualiza la página.",
  // 409
  "evaluaciones-solo-lectura": "Con el curso en este estado las evaluaciones y el banco son de solo lectura. Actualiza la página.",
  "pregunta-archivada": "La pregunta está archivada. Actualiza la página.",
  "tipo-no-editable": "El tipo de una pregunta no cambia: crea otra pregunta.",
  "tema-duplicado": "Ya hay un tema con ese nombre en la asignatura.",
  "fechas-no-editables": "Las fechas ya no se pueden cambiar porque la evaluación es visible. Actualiza la página.",
  "estructura-no-editable": "La evaluación ya tiene intentos: no se cambian la duración, la navegación ni el orden aleatorio.",
  "intentos-no-reducibles": "Los intentos permitidos ya no se pueden bajar porque la evaluación tiene intentos.",
  "evaluacion-con-intentos": "La evaluación ya tiene intentos: sus preguntas, sus puntos y sus versiones quedan fijados.",
  "sin-preguntas": "La evaluación necesita al menos una pregunta.",
  "ya-actualizada": "La pregunta ya usa la última versión. Actualiza la página.",
  "ya-publicada": "La evaluación ya estaba publicada. Actualiza la página.",
  "no-publicada": "La evaluación no estaba publicada. Actualiza la página.",
  "ya-visible": "La publicación ya no se puede retirar porque la evaluación ya es visible (o lo será en menos de un minuto).",
  "solo-borrador": "Solo se puede borrar un borrador.",
  "evaluacion-con-historial": "La evaluación estuvo publicada y no se puede borrar: se conserva el historial.",
  "evaluacion-invalidada": "La evaluación está invalidada: es de solo lectura. Actualiza la página.",
  "evaluacion-no-invalidada": "Solo se sustituye una evaluación invalidada. Actualiza la página.",
  "ya-tiene-sustituta": "La evaluación invalidada ya tiene una sustituta.",
  "evaluacion-no-visible": "La evaluación todavía no es visible: no hay nada que invalidar.",
  "calificaciones-publicadas": "Las calificaciones ya están publicadas: esto ya no se puede hacer.",
  "plazo-abierto": "Este estudiante todavía tiene su plazo abierto: no se le puede registrar «No rendida» hasta su cierre.",
  "solicitudes-plazo-pendientes": "Hay solicitudes de plazo pendientes: resuélvelas antes de publicar las calificaciones.",
  "plazos-individuales-abiertos": "Algún estudiante todavía tiene su plazo abierto: espera a que llegue su cierre para publicar.",
  // Rendición (estudiante)
  "evaluacion-sin-preguntas": "La evaluación no tiene preguntas todavía.",
  "evaluacion-no-abierta": "La evaluación aún no abre.",
  "evaluacion-cerrada": "La evaluación ya cerró.",
  "intentos-agotados": "Ya usaste todos los intentos permitidos.",
  "curso-no-iniciado": "El curso aún no ha comenzado: todavía no se puede rendir.",
  "tiempo-agotado": "El tiempo del intento terminó: se cerró con las respuestas que alcanzaron a guardarse.",
  "intento-finalizado": "El intento ya finalizó.",
  "pregunta-no-disponible": "La navegación es secuencial: solo se responde la pregunta actual.",
  "ultima-pregunta": "Es la última pregunta: envía la evaluación.",
  "navegacion-libre": "La navegación es libre: no hace falta avanzar.",
  "obligatoria-sin-responder": "Responde esta pregunta obligatoria para avanzar.",
  "obligatorias-sin-responder": "Responde las preguntas obligatorias antes de enviar.",
  // Preguntas abiertas y adjuntos (fase B). Los códigos de mensaje dinámico (`texto-demasiado-largo`, `puntos-invalidos`,
  // `demasiados-adjuntos`, `archivo-grande`, `abiertas-sin-revisar`, `intentos-en-curso`, `estudiantes-sin-calificar`) no se traducen
  // aquí: el backend trae el número exacto en su mensaje y debe verse tal cual (ver `CODIGOS_CON_MENSAJE_DEL_SERVIDOR`).
  "adjuntos-no-admitidos": "Solo las preguntas de respuesta corta o larga admiten adjuntos.",
  "adjuntos-no-permitidos": "Esta pregunta no admite archivos adjuntos.",
  "formato-invalido": "Alguno de los formatos de archivo elegidos no es válido.",
  "formatos-requeridos": "Elige al menos un formato de archivo.",
  "respuesta-modelo-no-admitida": "Solo las preguntas de respuesta corta o larga llevan respuesta modelo.",
  "texto-no-admitido": "Esta pregunta se responde con opciones, no con texto.",
  "texto-requerido": "Escribe la respuesta (puede ir vacía para borrarla).",
  "opciones-requeridas": "Indica las opciones elegidas (puede ir vacío para borrar la respuesta).",
  "archivos-requeridos": "Elige un archivo.",
  "archivo-vacio": "El archivo está vacío.",
  "formato-no-permitido": "El formato del archivo no está admitido para esta pregunta.",
  "tipo-incoherente": "El contenido del archivo no corresponde a su extensión.",
  "firma-incoherente": "El contenido del archivo no corresponde a su formato.",
  "archivo-malicioso": "El análisis de seguridad rechazó el archivo.",
  "demasiados-archivos": `La retroalimentación admite como mucho ${MAX_ARCHIVOS_RETROALIMENTACION} archivos.`,
  // Calificación y publicación (fase B)
  "intento-invalido": "El intento elegido no es de este estudiante en esta evaluación. Actualiza la página.",
  "intento-en-curso": "El intento todavía está en curso: se revisa cuando termina.",
  "sujeto-invalido": "Indica a quién registrar o elige «todos los que faltan».",
  "no-rendida": "El estudiante está registrado como «No rendida».",
  "ya-rindio": "Este estudiante ya rindió la evaluación.",
  "ya-calificada": "Este estudiante ya tiene calificación.",
  "evaluacion-no-publicada": "La evaluación no está publicada.",
  "evaluacion-no-cerrada": "Esto se hace cuando la evaluación ya cerró.",
  "calificaciones-solo-lectura": "Con el curso en este estado las calificaciones son de solo consulta. Actualiza la página.",
  "calificaciones-ya-publicadas": "Las calificaciones de esta evaluación ya están publicadas. Actualiza la página.",
  "sin-calificaciones": "Todavía no hay calificaciones que publicar.",
  // Del propio sitio
  "origen-no-permitido": "La petición no viene de esta aplicación. Recarga la página e inténtalo de nuevo.",
  "no-autorizado": "Tu sesión no tiene permiso para esta operación.",
  "metodo-no-permitido": "La petición no es válida. Recarga la página e inténtalo de nuevo.",
  "longitud-invalida": "La petición no es válida. Recarga la página e inténtalo de nuevo.",
  "no-disponible": "El servicio no responde en este momento. Inténtalo de nuevo.",
}

/** Códigos cuyo mensaje trae un dato del servidor (un tope o un conteo): se muestra el del backend, sin traducir. */
export const CODIGOS_CON_MENSAJE_DEL_SERVIDOR = ["texto-demasiado-largo", "puntos-invalidos", "demasiados-adjuntos", "archivo-grande", "abiertas-sin-revisar", "intentos-en-curso", "estudiantes-sin-calificar"] as const

/** Códigos de error que la interfaz traduce (los usan las pruebas). */
export const CODIGOS_EVALUACION = Object.keys(MENSAJES_ERROR)

export function mensajeErrorEvaluacion(codigo: string, mensajeBackend: string): string {
  return MENSAJES_ERROR[codigo] ?? mensajeBackend
}

/** Estas respuestas significan que el intento ya se cerró: la pantalla debe recargar el intento en lugar de mostrar un error suelto. */
export const CODIGOS_INTENTO_CERRADO = ["tiempo-agotado", "intento-finalizado"] as const
export const intentoCerrado = (codigo: string) => (CODIGOS_INTENTO_CERRADO as readonly string[]).includes(codigo)

// ------------------------------------------------------------------ validación de la puntuación y de la calificación (fase B)
export interface DatosPuntuacion {
  puntos: number
  comentario: string | null
  motivo?: string | null
}

/** Primer problema de una puntuación manual, o `null`. `maximo` son los puntos de la pregunta. */
export function validarPuntuacion(d: unknown, maximo: number, exigirMotivo: boolean): string | null {
  if (!d || typeof d !== "object") return "Los datos de la puntuación no son válidos."
  const x = d as Record<string, unknown>
  if (typeof x.puntos !== "number" || !Number.isFinite(x.puntos) || x.puntos < 0 || Math.round(x.puntos * 100) > Math.round(maximo * 100) || Math.abs(Math.round(x.puntos * 100) - x.puntos * 100) > 1e-6)
    return `Los puntos van de 0 a ${textoPuntos(maximo)}, con hasta 2 decimales.`
  if (x.comentario != null && (typeof x.comentario !== "string" || x.comentario.length > MAX_COMENTARIO_PREGUNTA)) return `El comentario admite hasta ${MAX_COMENTARIO_PREGUNTA.toLocaleString(LOCALE)} caracteres.`
  if (exigirMotivo && !motivoValido(x.motivo)) return "Escribe el motivo del cambio (de 3 a 500 caracteres)."
  if (!exigirMotivo && x.motivo != null && x.motivo !== "" && !motivoValido(x.motivo)) return "El motivo debe tener de 3 a 500 caracteres."
  return null
}

export interface DatosCalificacionEvaluacion {
  intentoId: string
  retroalimentacion: string | null
  motivo?: string | null
}

/** Primer problema al confirmar el intento que cuenta de un estudiante, o `null`. */
export function validarCalificacionEvaluacion(d: unknown, exigirMotivo: boolean): string | null {
  if (!d || typeof d !== "object") return "Los datos de la calificación no son válidos."
  const x = d as Record<string, unknown>
  if (!idValido(x.intentoId)) return "Elige el intento que cuenta."
  if (x.retroalimentacion != null && (typeof x.retroalimentacion !== "string" || x.retroalimentacion.length > MAX_RETROALIMENTACION_EVALUACION)) return `La retroalimentación admite hasta ${MAX_RETROALIMENTACION_EVALUACION.toLocaleString(LOCALE)} caracteres.`
  if (exigirMotivo && !motivoValido(x.motivo)) return "Escribe el motivo del cambio (de 3 a 500 caracteres)."
  if (!exigirMotivo && x.motivo != null && x.motivo !== "" && !motivoValido(x.motivo)) return "El motivo debe tener de 3 a 500 caracteres."
  return null
}

// ------------------------------------------------------------------ respuesta de las subidas de evaluaciones (route handlers)
export type ResultadoSubidaEvaluacion<T> = { ok: true; datos: T } | { ok: false; estado: number; /** Código de error del backend, si lo hay. */ error: string; mensaje: string }

/**
 * Convierte la respuesta JSON de una subida en un resultado con el mensaje ya traducido. Como el tope de tamaño depende de la
 * pregunta, el mensaje del backend (que lo trae) se respeta; solo se rellena el de multer cuando no hay mensaje.
 */
export function interpretarRespuestaSubidaEvaluacion<T>(estado: number, cuerpo: unknown): ResultadoSubidaEvaluacion<T> {
  if (estado >= 200 && estado < 300 && cuerpo && typeof cuerpo === "object") return { ok: true, datos: cuerpo as T }
  const c = (cuerpo && typeof cuerpo === "object" ? cuerpo : {}) as Record<string, unknown>
  const mensajeValidacion = Array.isArray(c.message) ? String(c.message[0]) : typeof c.message === "string" ? c.message : null
  const deMulter = estado === 400 && typeof c.mensaje !== "string" && /too many files|unexpected field/i.test(mensajeValidacion ?? "")
  const grande = estado === 413 && typeof c.mensaje !== "string"
  const codigo = deMulter ? "demasiados-archivos" : grande ? "archivo-grande" : typeof c.error === "string" ? c.error : ""
  // Los textos de multer vienen en inglés: no se muestran.
  const mensaje = typeof c.mensaje === "string" ? c.mensaje : deMulter || grande ? null : mensajeValidacion
  const respaldo = grande ? "El archivo supera el tamaño máximo permitido." : "No se pudo completar la operación. Inténtalo de nuevo."
  // 504 del propio sitio: la subida se cortó (no es el tiempo del intento).
  if (estado === 504 && codigo === "tiempo-agotado") return { ok: false, estado, error: codigo, mensaje: "La subida tardó demasiado y se cortó. Revisa si el archivo quedó en la respuesta antes de volver a intentarlo." }
  return { ok: false, estado, error: codigo, mensaje: mensajeErrorEvaluacion(codigo, mensaje ?? respaldo) }
}
