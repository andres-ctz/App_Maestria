/** Tipos, adaptadores, mensajes y validación de las extensiones y reaperturas (§10.4–§10.5, D-168…D-180). Sin dependencias de servidor. */
import { ahoraLocalEcuador, esFechaHoraLocal, idValido, nombrePersona, type CursoActividadesApi, type DisponibilidadApi, type FechaHoraApi, type ModalidadApi, type PersonaApi } from "@/lib/actividades/tipos"

export type TipoPlazoApi = "extension" | "reapertura"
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
  actividad: { id: string; titulo: string; asignaturaId: string; modalidad: ModalidadApi }
  asignatura: { id: string; nombre: string }
  curso: CursoActividadesApi
  tipo: TipoPlazoApi
  alcance: AlcancePlazoApi
  nuevaFecha: FechaHoraApi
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
  nuevaFecha: string
  motivo: string
}

// ------------------------------------------------------------------ adaptadores (tolerantes a listas ausentes)
const lista = <T>(valor: T[] | null | undefined): T[] => (Array.isArray(valor) ? valor : [])

export const aSolicitudPlazo = (s: SolicitudPlazoApi): SolicitudPlazoApi => ({
  ...s,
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

export const aListaSolicitudesPlazo = (r: ListaSolicitudesPlazoApi): ListaSolicitudesPlazoApi => ({ solicitudes: lista(r.solicitudes).map(aSolicitudPlazo) })

export const aResultadoPlazo = (r: ResultadoPlazoApi): ResultadoPlazoApi => ({ solicitud: aSolicitudPlazo(r.solicitud), avisos: lista(r.avisos) })

// ------------------------------------------------------------------ etiquetas
export const etiquetaTipoPlazo: Record<TipoPlazoApi, string> = { extension: "Extensión", reapertura: "Reapertura" }
export const etiquetaEstadoSolicitud: Record<EstadoSolicitudPlazoApi, string> = { pendiente: "Pendiente", aprobada: "Aprobada", rechazada: "Rechazada", cancelada: "Cancelada" }
export const toneEstadoSolicitud = { pendiente: "warning", aprobada: "success", rechazada: "danger", cancelada: "neutral" } as const
export const ESTADOS_SOLICITUD: EstadoSolicitudPlazoApi[] = ["pendiente", "aprobada", "rechazada", "cancelada"]

/** «Todos los estudiantes», «Ana Pérez», «Ana Pérez y 2 más»… según el alcance. */
export function resumenDestinatarios(s: Pick<SolicitudPlazoApi, "alcance" | "destinatarios" | "actividad">): string {
  if (s.alcance === "todos") return s.actividad.modalidad === "grupal" ? "Todos los grupos" : "Todos los estudiantes"
  const d = s.destinatarios
  if (d.length === 0) return "—"
  if (d.length === 1) return d[0].nombre
  return `${d[0].nombre} y ${d.length - 1} más`
}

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

// ------------------------------------------------------------------ mensajes de error por código
const MENSAJES_PLAZO: Record<string, string> = {
  // 400
  "fecha-invalida": "La fecha y la hora no son válidas. Elígelas con el selector.",
  "fecha-pasada": "La nueva fecha ya pasó: elige una fecha posterior a este momento.",
  "fecha-no-posterior": "La nueva fecha debe ser posterior al plazo vigente. Nada se acorta ni se revoca.",
  "alcance-invalido": "Una extensión es solo para estudiantes o grupos seleccionados; para todos pide una reapertura.",
  "destinatarios-invalidos": "La selección ya no es válida (alguien se retiró o el grupo cambió). Actualiza la página.",
  "motivo-obligatorio": `Escribe el motivo (de ${MOTIVO_PLAZO_MIN} a ${MOTIVO_PLAZO_MAX} caracteres).`,
  // 404
  "no-encontrado": "La actividad o la solicitud ya no existe o no está a tu alcance. Actualiza la página.",
  // 409
  "calificaciones-publicadas": "Las calificaciones de esta actividad ya están publicadas: no se pueden pedir ni conceder más plazos.",
  "plazos-solo-lectura": "Con el curso en este estado las extensiones y reaperturas son de solo consulta. Actualiza la página.",
  "actividad-no-visible": "La actividad todavía no es visible: antes de eso se editan sus fechas.",
  "solicitud-resuelta": "La solicitud ya fue resuelta o cancelada. Actualiza la página.",
  autoaprobacion: "No puedes resolver una solicitud que hiciste tú: cancélala o pide que la resuelva otra persona.",
  "no-autorizado": "Tu sesión no tiene permiso para esta operación.",
}

/** Códigos que la interfaz de plazos traduce (los usan las pruebas). */
export const CODIGOS_PLAZO = Object.keys(MENSAJES_PLAZO)

export const mensajeErrorPlazo = (codigo: string, mensajeBackend: string): string => MENSAJES_PLAZO[codigo] ?? mensajeBackend
