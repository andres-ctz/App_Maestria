/** Tipos, adaptadores, validaciones, mensajes y reloj de las evaluaciones en línea (§11, fase A, D-181…D-207). Sin dependencias de servidor. */
import {
  MOTIVO_MAX,
  MOTIVO_MIN,
  esFechaHoraLocal,
  idValido,
  motivoValido,
  type CursoActividadesApi,
  type DisponibilidadApi,
  type FechaHoraApi,
} from "@/lib/actividades/tipos"

export { esFechaHoraLocal, idValido, motivoValido, MOTIVO_MAX, MOTIVO_MIN }
export type { CursoActividadesApi, DisponibilidadApi, FechaHoraApi }

export type TipoPreguntaApi = "seleccion_unica" | "seleccion_multiple" | "verdadero_falso"
export type NavegacionApi = "libre" | "secuencial"
export type MomentoRevisionApi = "al_enviar" | "al_cierre" | "al_publicar" | "nunca"
/** `sistema`: el curso pasó a Suspendido, Finalizado o Cancelado con el intento en curso (D-207). */
export type OrigenFinApi = "estudiante" | "tiempo" | "cierre_general" | "sistema"
export type EstadoEvaluacionApi = "borrador" | "publicada"
export type AccionEvaluacion = "publicar" | "retirar" | "borrar"
export type MotivoSinInicioApi = "borrador" | "programada" | "cerrada" | "curso-no-iniciado" | "curso-solo-lectura" | "intentos-agotados"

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
/** Cada cuántos segundos se guardan las respuestas pendientes durante la rendición. */
export const SEGUNDOS_GUARDADO = 20
/** Umbrales (segundos restantes) en que el lector de pantalla anuncia el tiempo. */
export const UMBRALES_ANUNCIO = [300, 60] as const

// ------------------------------------------------------------------ API: banco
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
  creadoPor: string
  creadoEn: string
  actualizadaEn: FechaHoraApi
  permisos: PermisosEvaluacionApi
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
  /** En curso con el límite ya pasado, todavía sin cerrar: no es un intento activo. */
  vencido: boolean
  respondidas: number
  totalPreguntas: number
}

export interface IntentosDeEvaluacionApi {
  evaluacion: { id: string; titulo: string; asignatura: { id: string; nombre: string }; curso: CursoActividadesApi }
  intentos: IntentoResumenTutorApi[]
}

export interface IntentoDetalleTutorApi extends IntentoResumenTutorApi {
  evaluacionId: string
  preguntas: {
    ordenMostrado: number
    tipo: TipoPreguntaApi
    enunciado: string
    puntos: number
    obligatoria: boolean
    respondida: boolean
    correcta: boolean | null
    puntosObtenidos: number | null
    elegidas: string[]
    opciones: OpcionTutorApi[]
  }[]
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

export interface EvaluacionEstudianteApi extends ResumenEstudianteApi {
  instrucciones: string | null
  curso: CursoActividadesApi
  intentos: IntentoListadoApi[]
}

export interface OpcionEstudianteApi {
  id: string
  texto: string
  /** Solo si la configuración de la evaluación ya permite ver las correctas (D-196, D-205). */
  correcta?: boolean
}

export interface PreguntaIntentoApi {
  id: string
  orden: number
  tipo: TipoPreguntaApi
  enunciado: string
  puntos: number
  obligatoria: boolean
  opciones: OpcionEstudianteApi[]
  respuesta?: { opcionIds: string[]; guardadoEn: FechaHoraApi } | null
  respondida?: boolean
  acerto?: boolean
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

export const aPregunta = (p: PreguntaApi): PreguntaApi => ({ ...p, opciones: lista(p.opciones), versiones: p.versiones ? p.versiones.map((v) => ({ ...v, opciones: lista(v.opciones) })) : undefined })
export const aBanco = (b: BancoApi): BancoApi => ({ ...b, temas: lista(b.temas), preguntas: lista(b.preguntas).map(aPregunta) })
export const aEvaluacionTutor = (e: EvaluacionTutorApi): EvaluacionTutorApi => ({
  ...e,
  preguntas: lista(e.preguntas).map((p) => ({ ...p, opciones: lista(p.opciones) })),
  avisos: lista(e.avisos),
  historial: lista(e.historial).map((h) => ({ ...h, campos: lista(h.campos) })),
  registroDisponibilidad: lista(e.registroDisponibilidad),
})
export const aEvaluacionesDeAsignatura = (r: EvaluacionesDeAsignaturaApi): EvaluacionesDeAsignaturaApi => ({ ...r, evaluaciones: lista(r.evaluaciones) })
export const aEvaluacionesDeCurso = (r: EvaluacionesDeCursoApi): EvaluacionesDeCursoApi => ({ ...r, asignaturas: lista(r.asignaturas).map((a) => ({ ...a, evaluaciones: lista(a.evaluaciones) })) })
export const aIndiceEvaluaciones = (r: IndiceEvaluacionesApi): IndiceEvaluacionesApi => ({ cursos: lista(r.cursos).map((c) => ({ ...c, asignaturas: lista(c.asignaturas) })) })
export const aIntentosDeEvaluacion = (r: IntentosDeEvaluacionApi): IntentosDeEvaluacionApi => ({ ...r, intentos: lista(r.intentos) })
export const aIntentoDetalleTutor = (r: { intento: IntentoDetalleTutorApi }): { intento: IntentoDetalleTutorApi } => ({
  intento: { ...r.intento, preguntas: lista(r.intento.preguntas).map((p) => ({ ...p, elegidas: lista(p.elegidas), opciones: lista(p.opciones) })) },
})
export const aMisEvaluaciones = (r: MisEvaluacionesApi): MisEvaluacionesApi => ({ cursos: lista(r.cursos).map((c) => ({ ...c, evaluaciones: lista(c.evaluaciones) })) })
export const aEvaluacionEstudiante = (e: EvaluacionEstudianteApi): EvaluacionEstudianteApi => ({ ...e, intentos: lista(e.intentos) })
export const aIntentoEstudiante = (i: IntentoEstudianteApi): IntentoEstudianteApi => ({
  ...i,
  revision: i.revision ?? { respuestas: false, aciertos: false, correctas: false },
  preguntas: lista(i.preguntas).map((p) => ({ ...p, opciones: lista(p.opciones) })),
})
export const aVistaIntento = <T extends { intento: IntentoEstudianteApi }>(r: T): T => ({ ...r, intento: aIntentoEstudiante(r.intento) })

// ------------------------------------------------------------------ etiquetas
export const etiquetaTipo: Record<TipoPreguntaApi, string> = { seleccion_unica: "Selección única", seleccion_multiple: "Selección múltiple", verdadero_falso: "Verdadero o falso" }
export const etiquetaNavegacion: Record<NavegacionApi, string> = { libre: "Libre", secuencial: "Secuencial" }
export const etiquetaMomento: Record<MomentoRevisionApi, string> = {
  al_enviar: "Al enviar cada intento",
  al_cierre: "Cuando cierre la evaluación",
  al_publicar: "Cuando se publiquen las calificaciones",
  nunca: "Nunca",
}
export const MOMENTOS: MomentoRevisionApi[] = ["al_enviar", "al_cierre", "al_publicar", "nunca"]
export const TIPOS_PREGUNTA: TipoPreguntaApi[] = ["seleccion_unica", "seleccion_multiple", "verdadero_falso"]

/** Quién o qué cerró el intento. «Sistema» no es un envío del estudiante (D-207). */
export const etiquetaOrigenFin: Record<OrigenFinApi, string> = {
  estudiante: "Enviado por el estudiante",
  tiempo: "Se cerró al agotarse el tiempo",
  cierre_general: "Se cerró al terminar la evaluación",
  sistema: "Cerrado por el sistema (el curso cambió de estado)",
}
export const etiquetaOrigenFinEstudiante: Record<OrigenFinApi, string> = {
  estudiante: "Lo enviaste tú",
  tiempo: "Se cerró al agotarse el tiempo",
  cierre_general: "Se cerró al terminar la evaluación",
  sistema: "Se cerró porque el curso cambió de estado",
}

const MOTIVOS_SIN_INICIO: Record<MotivoSinInicioApi, string> = {
  borrador: "La evaluación todavía no está publicada.",
  programada: "La evaluación aún no abre.",
  cerrada: "La evaluación ya cerró.",
  "curso-no-iniciado": "El curso aún no ha comenzado: todavía no se puede rendir.",
  "curso-solo-lectura": "Con el curso en este estado las evaluaciones son de solo consulta.",
  "intentos-agotados": "Ya usaste todos los intentos permitidos.",
}
export const textoMotivoSinInicio = (m: MotivoSinInicioApi | null): string | null => (m ? (MOTIVOS_SIN_INICIO[m] ?? null) : null)

export function textoDuracion(minutos: number): string {
  if (minutos < 60) return `${minutos} min`
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

export const textoIntentos = (usados: number, maximos: number) => `${usados} de ${maximos} ${maximos === 1 ? "intento" : "intentos"}`
export const textoPuntos = (n: number) => n.toLocaleString("es-EC", { maximumFractionDigits: 2 })
export const textoNota = (n: number) => n.toLocaleString("es-EC", { maximumFractionDigits: 2 })

// ------------------------------------------------------------------ banco: validación del editor de preguntas
export interface DatosPregunta {
  tipo: TipoPreguntaApi
  enunciado: string
  temaId: string | null
  /** Selección única o múltiple: de 2 a 10 opciones. Verdadero/falso no lleva opciones. */
  opciones: { texto: string; correcta: boolean }[]
  /** Solo verdadero o falso: cuál es la respuesta correcta. */
  verdadera: boolean | null
  motivo?: string | null
}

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
  if (x.enunciado.trim().length > MAX_ENUNCIADO) return p("enunciado", `El enunciado admite hasta ${MAX_ENUNCIADO.toLocaleString("es-EC")} caracteres.`)
  if (x.motivo != null && x.motivo !== "" && !motivoValido(x.motivo)) return p("motivo", "El motivo debe tener de 3 a 500 caracteres.")
  const opciones = Array.isArray(x.opciones) ? x.opciones : []
  if (x.tipo === "verdadero_falso") {
    if (opciones.length > 0) return p("opciones", "Una pregunta de verdadero o falso no lleva opciones.")
    if (typeof x.verdadera !== "boolean") return p("verdadera", "Indica si la afirmación es verdadera o falsa.")
    return null
  }
  if (typeof x.verdadera === "boolean") return p("verdadera", "Solo las preguntas de verdadero o falso usan «verdadera».")
  if (opciones.length < MIN_OPCIONES) return p("opciones", `Una pregunta de selección necesita al menos ${MIN_OPCIONES} opciones.`)
  if (opciones.length > MAX_OPCIONES) return p("opciones", `Una pregunta admite como mucho ${MAX_OPCIONES} opciones.`)
  if (opciones.some((o) => typeof o?.texto !== "string" || o.texto.trim().length === 0)) return p("opciones", "Cada opción necesita texto.")
  if (opciones.some((o) => o.texto.trim().length > MAX_TEXTO_OPCION)) return p("opciones", `Cada opción admite hasta ${MAX_TEXTO_OPCION.toLocaleString("es-EC")} caracteres.`)
  if (new Set(opciones.map((o) => o.texto.trim().toLowerCase())).size !== opciones.length) return p("opciones", "Las opciones no pueden repetirse.")
  const correctas = opciones.filter((o) => o.correcta === true).length
  if (x.tipo === "seleccion_unica" && correctas !== 1) return p("opciones", "Marca exactamente una opción como correcta.")
  if (x.tipo === "seleccion_multiple" && correctas < 1) return p("opciones", "Marca al menos una opción como correcta.")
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
    ...(d.tipo === "verdadero_falso" ? { verdadera: d.verdadera === true } : { opciones: d.opciones.map((o) => ({ texto: o.texto.trim(), correcta: o.correcta })) }),
    ...(motivo ? { motivo } : {}),
  }
}

/** Verdadero/falso se edita con «verdadera»: para precargar el editor desde una pregunta existente. */
export function verdaderaDe(p: Pick<PreguntaApi, "tipo" | "opciones">): boolean | null {
  if (p.tipo !== "verdadero_falso") return null
  return p.opciones.find((o) => o.correcta)?.texto === "Verdadero"
}

// ------------------------------------------------------------------ evaluación: validación del formulario
export interface DatosEvaluacion {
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
  if (x.instrucciones != null && (typeof x.instrucciones !== "string" || x.instrucciones.length > MAX_INSTRUCCIONES)) return p("instrucciones", `Las instrucciones admiten hasta ${MAX_INSTRUCCIONES.toLocaleString("es-EC")} caracteres.`)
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

export interface FilaPreguntaEvaluacion {
  preguntaId: string
  puntos: number
  obligatoria: boolean
}

/** Lista de preguntas de la evaluación: sin repetidas, hasta 100 y con puntos de 0,01 a 9.999,99 (hasta 2 decimales). */
export function validarPreguntasEvaluacion(filas: unknown, exigirMotivo: boolean, motivo?: unknown): string | null {
  if (!Array.isArray(filas)) return "La lista de preguntas no es válida."
  if (filas.length > MAX_PREGUNTAS_EVALUACION) return `Una evaluación admite como mucho ${MAX_PREGUNTAS_EVALUACION} preguntas.`
  const ids = new Set<string>()
  for (const f of filas as Partial<FilaPreguntaEvaluacion>[]) {
    if (!idValido(f?.preguntaId)) return "Una de las preguntas no es válida."
    if (ids.has(f.preguntaId)) return "Una pregunta no puede aparecer dos veces en la evaluación."
    ids.add(f.preguntaId)
    if (!puntosValidos(f.puntos)) return "Los puntos van de 0,01 a 9.999,99, con hasta 2 decimales."
    if (f.obligatoria != null && typeof f.obligatoria !== "boolean") return "La obligatoriedad no es válida."
  }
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

const horaEc = new Intl.DateTimeFormat("es-EC", { timeZone: "America/Guayaquil", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })

/** «HH:mm:ss» de un instante, en hora de Ecuador (para «Guardado a las…»). */
export const horaLegible = (iso: string) => horaEc.format(new Date(iso))

// ------------------------------------------------------------------ rendición: guardado y envío
export type Respuestas = Record<string, string[]>

/** Preguntas cuya respuesta local difiere de la última guardada: son las que hay que enviar al guardar. */
export function preguntasPorGuardar(locales: Respuestas, guardadas: Respuestas): string[] {
  const igual = (a: string[] = [], b: string[] = []) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i])
  return Object.keys(locales).filter((id) => !igual(locales[id], guardadas[id]))
}

/** Qué debe mostrar el estado de guardado cuando termina un guardado correcto: si quedan cambios locales, «pendiente». */
export function faseTrasGuardar(locales: Respuestas, guardadas: Respuestas): "pendiente" | "guardado" {
  return preguntasPorGuardar(locales, guardadas).length > 0 ? "pendiente" : "guardado"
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
  "demasiadas-preguntas": `Una evaluación admite como mucho ${MAX_PREGUNTAS_EVALUACION} preguntas.`,
  "pregunta-repetida": "Una pregunta no puede aparecer dos veces en la evaluación.",
  "pregunta-invalida": "Una de las preguntas ya no existe o no es de esta asignatura. Actualiza la página.",
  "tema-invalido": "El tema no existe o no es de esta asignatura. Actualiza la página.",
  "opciones-invalidas": "Alguna de las opciones no es válida para esta pregunta. Actualiza la página.",
  "cierre-pasado": "El cierre ya pasó: corrige las fechas antes de publicar.",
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
  // Del propio sitio
  "origen-no-permitido": "La petición no viene de esta aplicación. Recarga la página e inténtalo de nuevo.",
  "no-autorizado": "Tu sesión no tiene permiso para esta operación.",
  "no-disponible": "El servicio no responde en este momento. Inténtalo de nuevo.",
}

/** Códigos de error que la interfaz traduce (los usan las pruebas). */
export const CODIGOS_EVALUACION = Object.keys(MENSAJES_ERROR)

export function mensajeErrorEvaluacion(codigo: string, mensajeBackend: string): string {
  return MENSAJES_ERROR[codigo] ?? mensajeBackend
}

/** Estas respuestas significan que el intento ya se cerró: la pantalla debe recargar el intento en lugar de mostrar un error suelto. */
export const CODIGOS_INTENTO_CERRADO = ["tiempo-agotado", "intento-finalizado"] as const
export const intentoCerrado = (codigo: string) => (CODIGOS_INTENTO_CERRADO as readonly string[]).includes(codigo)
