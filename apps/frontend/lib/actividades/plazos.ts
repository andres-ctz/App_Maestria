/** Tipos, adaptadores, mensajes y validación de las extensiones y reaperturas de actividades y evaluaciones (§10.4–§10.5, §11.5, D-168…D-180, D-245…D-261). Sin dependencias de servidor. */
import { ahoraLocalEcuador, esFechaHoraLocal, idValido, nombrePersona, type CursoActividadesApi, type DisponibilidadApi, type FechaHoraApi, type ModalidadApi, type PersonaApi } from "@/lib/actividades/tipos"

/** `tiempo` («Más tiempo», D-246) solo existe en evaluaciones. */
export type TipoPlazoApi = "extension" | "reapertura" | "tiempo"
export type AlcancePlazoApi = "todos" | "seleccionados"
export type EstadoSolicitudPlazoApi = "pendiente" | "aprobada" | "rechazada" | "cancelada"

export interface DestinatarioPlazoApi {
  tipo: "estudiante" | "grupo"
  matriculaId: string | null
  grupoId: string | null
  nombre: string
}

export interface SolicitudPlazoApi {
  id: string
  /** Una de las dos es nula (D-245). */
  actividad: { id: string; titulo: string; asignaturaId: string; modalidad: ModalidadApi } | null
  evaluacion: { id: string; titulo: string; asignaturaId: string } | null
  asignatura: { id: string; nombre: string }
  curso: CursoActividadesApi
  tipo: TipoPlazoApi
  alcance: AlcancePlazoApi
  /** Nula solo en «Más tiempo». */
  nuevaFecha: FechaHoraApi | null
  /** Solo en «Más tiempo» (D-246). */
  minutosAdicionales: number | null
  motivo: string
  /** Concesión directa del coordinador o administrador. */
  directa: boolean
  estado: EstadoSolicitudPlazoApi
  solicitadoPor: PersonaApi
  solicitadoEn: FechaHoraApi
  resueltoPor: PersonaApi | null
  resueltoEn: FechaHoraApi | null
  motivoResolucion: string | null
  vencimientoAnterior: FechaHoraApi | null
  canceladaEn: FechaHoraApi | null
  origenCancelacion: "usuario" | "sistema" | null
  /** Vacío si el alcance es «todos». */
  destinatarios: DestinatarioPlazoApi[]
  propia: boolean
  /** Acciones que el backend permite hoy a quien consulta (D-173, D-179). Las vuelve a validar al escribir. */
  puedeCancelar: boolean
  puedeAprobar: boolean
  puedeRechazar: boolean
}

export interface SujetoPlazoApi {
  tipo: "estudiante" | "grupo"
  matriculaId: string | null
  grupoId: string | null
  nombre: string
  plazo: FechaHoraApi
  extendido: boolean
  abierto: boolean
  /** Solo evaluaciones: mayor concesión de «Más tiempo» aprobada (0 si no tiene) y la duración que rige para la persona. */
  minutosAdicionales?: number
  duracionMinutos?: number
}

export interface PlazosDeActividadApi {
  actividad: {
    id: string
    titulo: string
    asignaturaId: string
    modalidad: ModalidadApi
    disponibilidad: DisponibilidadApi
    /** Vencimiento original. */
    fechaVencimiento: FechaHoraApi
    /** Plazo general vigente. */
    vencimientoVigente: FechaHoraApi
    calificacionesPublicadas: boolean
  }
  curso: CursoActividadesApi
  permisos: { solicitar: boolean; resolver: boolean; conceder: boolean }
  /** Por qué no se puede pedir ni conceder ahora (nulo si se puede). */
  aviso: string | null
  solicitudes: SolicitudPlazoApi[]
  sujetos: SujetoPlazoApi[]
}

export interface PlazosDeEvaluacionApi {
  evaluacion: {
    id: string
    titulo: string
    asignaturaId: string
    disponibilidad: DisponibilidadApi
    /** Cierre original. */
    fechaCierre: FechaHoraApi
    /** Cierre general vigente. */
    cierreVigente: FechaHoraApi
    duracionMinutos: number
    calificacionesPublicadas: boolean
  }
  curso: CursoActividadesApi
  permisos: { solicitar: boolean; resolver: boolean; conceder: boolean }
  aviso: string | null
  /** D-261: aclaración fija sobre el tiempo adicional. */
  notaTiempo: string | null
  solicitudes: SolicitudPlazoApi[]
  sujetos: SujetoPlazoApi[]
}

export interface ListaSolicitudesPlazoApi {
  solicitudes: SolicitudPlazoApi[]
}

export interface ResultadoPlazoApi {
  solicitud: SolicitudPlazoApi
  /** D-177 y fecha posterior al fin del curso. */
  avisos: string[]
}

/** Lo que se envía al pedir o conceder: la fecha es local de Ecuador, «AAAA-MM-DDTHH:mm». */
export interface DatosSolicitudPlazo {
  tipo: TipoPlazoApi
  alcance: AlcancePlazoApi
  matriculaIds?: string[]
  grupoIds?: string[]
  /** Obligatoria salvo en «Más tiempo». */
  nuevaFecha?: string
  /** Solo en «Más tiempo»: de 1 a 480. */
  minutosAdicionales?: number
  motivo: string
}

// ------------------------------------------------------------------ adaptadores (tolerantes a listas ausentes)
const lista = <T>(valor: T[] | null | undefined): T[] => (Array.isArray(valor) ? valor : [])

export const aSolicitudPlazo = (s: SolicitudPlazoApi): SolicitudPlazoApi => ({
  ...s,
  actividad: s.actividad ?? null,
  evaluacion: s.evaluacion ?? null,
  nuevaFecha: s.nuevaFecha ?? null,
  minutosAdicionales: s.minutosAdicionales ?? null,
  destinatarios: lista(s.destinatarios),
  resueltoPor: s.resueltoPor ?? null,
  resueltoEn: s.resueltoEn ?? null,
  motivoResolucion: s.motivoResolucion ?? null,
  vencimientoAnterior: s.vencimientoAnterior ?? null,
  canceladaEn: s.canceladaEn ?? null,
  origenCancelacion: s.origenCancelacion ?? null,
  propia: Boolean(s.propia),
  puedeCancelar: Boolean(s.puedeCancelar),
  puedeAprobar: Boolean(s.puedeAprobar),
  puedeRechazar: Boolean(s.puedeRechazar),
})

export const aPlazosDeActividad = (r: PlazosDeActividadApi): PlazosDeActividadApi => ({
  ...r,
  permisos: { solicitar: Boolean(r.permisos?.solicitar), resolver: Boolean(r.permisos?.resolver), conceder: Boolean(r.permisos?.conceder) },
  aviso: r.aviso ?? null,
  solicitudes: lista(r.solicitudes).map(aSolicitudPlazo),
  sujetos: lista(r.sujetos),
})

const aSujetoPlazo = (s: SujetoPlazoApi): SujetoPlazoApi => ({ ...s, minutosAdicionales: typeof s.minutosAdicionales === "number" ? s.minutosAdicionales : 0 })

export const aPlazosDeEvaluacion = (r: PlazosDeEvaluacionApi): PlazosDeEvaluacionApi => ({
  ...r,
  permisos: { solicitar: Boolean(r.permisos?.solicitar), resolver: Boolean(r.permisos?.resolver), conceder: Boolean(r.permisos?.conceder) },
  aviso: r.aviso ?? null,
  notaTiempo: r.notaTiempo ?? null,
  solicitudes: lista(r.solicitudes).map(aSolicitudPlazo),
  sujetos: lista(r.sujetos).map(aSujetoPlazo),
})

export const aListaSolicitudesPlazo = (r: ListaSolicitudesPlazoApi): ListaSolicitudesPlazoApi => ({ solicitudes: lista(r.solicitudes).map(aSolicitudPlazo) })

export const aResultadoPlazo = (r: ResultadoPlazoApi): ResultadoPlazoApi => ({ solicitud: aSolicitudPlazo(r.solicitud), avisos: lista(r.avisos) })

// ------------------------------------------------------------------ etiquetas
export const etiquetaTipoPlazo: Record<TipoPlazoApi, string> = { extension: "Extensión", reapertura: "Reapertura", tiempo: "Más tiempo" }
export const etiquetaEstadoSolicitud: Record<EstadoSolicitudPlazoApi, string> = { pendiente: "Pendiente", aprobada: "Aprobada", rechazada: "Rechazada", cancelada: "Cancelada" }
export const toneEstadoSolicitud = { pendiente: "warning", aprobada: "success", rechazada: "danger", cancelada: "neutral" } as const
export const ESTADOS_SOLICITUD: EstadoSolicitudPlazoApi[] = ["pendiente", "aprobada", "rechazada", "cancelada"]

/** «Todos los estudiantes», «Ana Pérez», «Ana Pérez y 2 más»… según el alcance. */
export function resumenDestinatarios(s: Pick<SolicitudPlazoApi, "alcance" | "destinatarios" | "actividad">): string {
  if (s.alcance === "todos") return s.actividad?.modalidad === "grupal" ? "Todos los grupos" : "Todos los estudiantes"
  const d = s.destinatarios
  if (d.length === 0) return "—"
  if (d.length === 1) return d[0].nombre
  return `${d[0].nombre} y ${d.length - 1} más`
}

/** Título de la actividad o de la evaluación de la solicitud. */
export const tituloDeSolicitud = (s: Pick<SolicitudPlazoApi, "actividad" | "evaluacion">): string => s.actividad?.titulo ?? s.evaluacion?.titulo ?? ""

/** «Hasta el 12/12/2026 23:59» o, en «Más tiempo», «N min más». */
export const textoPlazoSolicitud = (s: Pick<SolicitudPlazoApi, "tipo" | "nuevaFecha" | "minutosAdicionales">): string =>
  s.tipo === "tiempo" ? `${s.minutosAdicionales ?? 0} min más` : `Hasta el ${s.nuevaFecha?.texto ?? "—"}`

/** Quién cerró la solicitud, en una línea. */
export function textoResolucion(s: SolicitudPlazoApi): string | null {
  if (s.estado === "aprobada" || s.estado === "rechazada") {
    const quien = s.resueltoPor ? nombrePersona(s.resueltoPor) : "Administración"
    const cuando = s.resueltoEn ? ` el ${s.resueltoEn.texto}` : ""
    return `${s.directa ? "Concedida" : s.estado === "aprobada" ? "Aprobada" : "Rechazada"} por ${quien}${cuando}`
  }
  if (s.estado === "cancelada") {
    const cuando = s.canceladaEn ? ` el ${s.canceladaEn.texto}` : ""
    return s.origenCancelacion === "sistema" ? `Cancelada por el sistema${cuando}` : `Cancelada por quien la pidió${cuando}`
  }
  return null
}

// ------------------------------------------------------------------ validación (la repite la acción de servidor)
export const MOTIVO_PLAZO_MIN = 3
export const MOTIVO_PLAZO_MAX = 2000
export const MAX_DESTINATARIOS_PLAZO = 500

export const motivoPlazoValido = (m: unknown): m is string => typeof m === "string" && m.trim().length >= MOTIVO_PLAZO_MIN && m.trim().length <= MOTIVO_PLAZO_MAX

/**
 * Primer problema de una solicitud o concesión, o `null`. D-172: una extensión es solo para seleccionados; una reapertura puede ser
 * para todos o para seleccionados. `plazoVigenteLocal` es el plazo que la nueva fecha debe superar (el general, o el mayor de los
 * elegidos); el backend lo vuelve a comprobar.
 */
export function validarSolicitudPlazo(d: unknown, modalidad: ModalidadApi, plazoVigenteLocal?: string | null, ahora: Date = new Date()): string | null {
  if (!d || typeof d !== "object") return "Los datos de la solicitud no son válidos."
  const x = d as Record<string, unknown>
  if (x.tipo !== "extension" && x.tipo !== "reapertura") return "Elige si es una extensión o una reapertura."
  if (x.alcance !== "todos" && x.alcance !== "seleccionados") return "Elige a quién alcanza."
  if (x.tipo === "extension" && x.alcance !== "seleccionados") return "Una extensión es solo para estudiantes o grupos seleccionados; para todos pide una reapertura."
  const ids = (modalidad === "grupal" ? x.grupoIds : x.matriculaIds) as unknown
  const otros = (modalidad === "grupal" ? x.matriculaIds : x.grupoIds) as unknown
  if (x.alcance === "todos") {
    if ((Array.isArray(ids) && ids.length) || (Array.isArray(otros) && otros.length)) return "Con «todos» no se eligen estudiantes ni grupos."
  } else {
    if (!Array.isArray(ids) || ids.length === 0) return modalidad === "grupal" ? "Elige al menos un grupo." : "Elige al menos un estudiante."
    if (ids.length > MAX_DESTINATARIOS_PLAZO || !ids.every(idValido)) return "La selección no es válida. Actualiza la página."
    if (Array.isArray(otros) && otros.length) return "La selección no es válida. Actualiza la página."
  }
  if (!esFechaHoraLocal(x.nuevaFecha)) return "Elige la nueva fecha y hora con el selector."
  if (x.nuevaFecha <= ahoraLocalEcuador(ahora)) return "La nueva fecha debe ser posterior a este momento."
  if (plazoVigenteLocal && x.nuevaFecha <= plazoVigenteLocal) return "La nueva fecha debe ser posterior al plazo vigente."
  if (!motivoPlazoValido(x.motivo)) return `Escribe el motivo (de ${MOTIVO_PLAZO_MIN} a ${MOTIVO_PLAZO_MAX} caracteres).`
  return null
}

export const MINUTOS_ADICIONALES_MIN = 1
export const MINUTOS_ADICIONALES_MAX = 480

/**
 * Lo mismo para una evaluación (§11.5): solo estudiantes (sin grupos); la extensión y «Más tiempo» son solo para seleccionados; «Más
 * tiempo» lleva minutos (1–480) y NO lleva fecha. `plazoVigenteLocal` es el cierre que la nueva fecha debe superar y `minutosVigentes`
 * el mayor tiempo adicional ya concedido a los elegidos (D-174: nada se acorta); el backend lo vuelve a comprobar.
 */
export function validarSolicitudPlazoEvaluacion(d: unknown, plazoVigenteLocal?: string | null, minutosVigentes = 0, ahora: Date = new Date()): string | null {
  if (!d || typeof d !== "object") return "Los datos de la solicitud no son válidos."
  const x = d as Record<string, unknown>
  if (x.tipo !== "extension" && x.tipo !== "reapertura" && x.tipo !== "tiempo") return "Elige si es una reapertura, una extensión o más tiempo."
  if (x.alcance !== "todos" && x.alcance !== "seleccionados") return "Elige a quién alcanza."
  if (x.tipo !== "reapertura" && x.alcance !== "seleccionados") return x.tipo === "tiempo" ? "«Más tiempo» es solo para estudiantes seleccionados." : "Una extensión es solo para estudiantes seleccionados; para todos pide una reapertura."
  if (Array.isArray(x.grupoIds) && x.grupoIds.length) return "Las evaluaciones no tienen grupos: elige estudiantes."
  const ids = x.matriculaIds
  if (x.alcance === "todos") {
    if (Array.isArray(ids) && ids.length) return "Con «todos» no se eligen estudiantes."
  } else {
    if (!Array.isArray(ids) || ids.length === 0) return "Elige al menos un estudiante."
    if (ids.length > MAX_DESTINATARIOS_PLAZO || !ids.every(idValido)) return "La selección no es válida. Actualiza la página."
  }
  if (x.tipo === "tiempo") {
    if (x.nuevaFecha != null && x.nuevaFecha !== "") return "«Más tiempo» no lleva fecha: indica los minutos."
    const m = x.minutosAdicionales
    if (typeof m !== "number" || !Number.isInteger(m) || m < MINUTOS_ADICIONALES_MIN || m > MINUTOS_ADICIONALES_MAX) return `Los minutos adicionales van de ${MINUTOS_ADICIONALES_MIN} a ${MINUTOS_ADICIONALES_MAX}.`
    if (m <= minutosVigentes) return `Los minutos deben superar el tiempo adicional que ya tienen (${minutosVigentes} min): nada se acorta.`
  } else {
    if (x.minutosAdicionales != null) return "Los minutos adicionales son solo de «Más tiempo»."
    if (!esFechaHoraLocal(x.nuevaFecha)) return "Elige la nueva fecha y hora con el selector."
    if (x.nuevaFecha <= ahoraLocalEcuador(ahora)) return "La nueva fecha debe ser posterior a este momento."
    if (plazoVigenteLocal && x.nuevaFecha <= plazoVigenteLocal) return "La nueva fecha debe ser posterior al cierre vigente."
  }
  if (!motivoPlazoValido(x.motivo)) return `Escribe el motivo (de ${MOTIVO_PLAZO_MIN} a ${MOTIVO_PLAZO_MAX} caracteres).`
  return null
}

// ------------------------------------------------------------------ mensajes de error por código
const MENSAJES_PLAZO: Record<string, string> = {
  // 400
  "fecha-invalida": "La fecha y la hora no son válidas. Elígelas con el selector.",
  "fecha-pasada": "La nueva fecha ya pasó: elige una fecha posterior a este momento.",
  "fecha-no-posterior": "La nueva fecha debe ser posterior al plazo vigente. Nada se acorta ni se revoca.",
  "alcance-invalido": "Una extensión es solo para estudiantes o grupos seleccionados; para todos pide una reapertura.",
  "destinatarios-invalidos": "La selección ya no es válida (alguien se retiró o el grupo cambió). Actualiza la página.",
  "motivo-obligatorio": `Escribe el motivo (de ${MOTIVO_PLAZO_MIN} a ${MOTIVO_PLAZO_MAX} caracteres).`,
  "minutos-no-superiores": "Los minutos deben superar el tiempo adicional que ya tiene cada elegido: nada se acorta ni se revoca.",
  "minutos-invalidos": `Los minutos adicionales van de ${MINUTOS_ADICIONALES_MIN} a ${MINUTOS_ADICIONALES_MAX}.`,
  "minutos-no-admitidos": "Los minutos adicionales son solo de «Más tiempo».",
  "fecha-no-admitida": "«Más tiempo» no lleva fecha: indica los minutos.",
  // 404
  "no-encontrado": "La actividad, la evaluación o la solicitud ya no existe o no está a tu alcance. Actualiza la página.",
  // 409
  "calificaciones-publicadas": "Las calificaciones ya están publicadas: no se pueden pedir ni conceder más plazos.",
  "evaluacion-no-visible": "La evaluación todavía no es visible: antes de eso se editan sus fechas.",
  "evaluacion-invalidada": "La evaluación está invalidada: es de solo lectura y no admite plazos.",
  "plazos-solo-lectura": "Con el curso en este estado las extensiones y reaperturas son de solo consulta. Actualiza la página.",
  "actividad-no-visible": "La actividad todavía no es visible: antes de eso se editan sus fechas.",
  "solicitud-resuelta": "La solicitud ya fue resuelta o cancelada. Actualiza la página.",
  autoaprobacion: "No puedes resolver una solicitud que hiciste tú: cancélala o pide que la resuelva otra persona.",
  "no-autorizado": "Tu sesión no tiene permiso para esta operación.",
}

/** Códigos que la interfaz de plazos traduce (los usan las pruebas). */
export const CODIGOS_PLAZO = Object.keys(MENSAJES_PLAZO)

export const mensajeErrorPlazo = (codigo: string, mensajeBackend: string): string => MENSAJES_PLAZO[codigo] ?? mensajeBackend
