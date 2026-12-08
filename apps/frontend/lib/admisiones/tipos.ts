/** Tipos, etiquetas y utilidades de admisiones y lista de espera (§7) para componentes de cliente. Sin dependencias de servidor. */
import { ZONA_HORARIA, LOCALE } from "@/lib/config/region"
import type { EstadoConvocatoriaApi } from "@/lib/convocatorias/tipos"

export type EstadoOfertaApi = "pendiente" | "aceptada" | "rechazada" | "vencida" | "anulada"
export type ResultadoAdmisionApi = "admitida" | "lista_espera" | "no_admitida"

export const etiquetaEstadoOferta: Record<EstadoOfertaApi, string> = {
  pendiente: "Pendiente",
  aceptada: "Aceptada",
  rechazada: "Rechazada",
  vencida: "Vencida",
  anulada: "Anulada",
}

export const tonoEstadoOferta = {
  pendiente: "warning",
  aceptada: "success",
  rechazada: "danger",
  vencida: "neutral",
  anulada: "neutral",
} as const satisfies Record<EstadoOfertaApi, "success" | "warning" | "danger" | "neutral" | "info">

export const etiquetaResultado: Record<ResultadoAdmisionApi, string> = {
  admitida: "Admitida",
  lista_espera: "Lista de espera",
  no_admitida: "No admitida",
}

export interface PersonaApi {
  nombres: string
  apellidos: string
  correo: string
  identificacion: string
}

export interface OfertaApi {
  id: string
  postulacionId: string
  estado: EstadoOfertaApi
  enviadaEn: string
  /** Último día para responder (AAAA-MM-DD, hora de Ecuador). */
  fechaLimite: string
  respondidaEn: string | null
  motivoAnulacion: string | null
  motivoSalto: string | null
  postulante: PersonaApi
  creadaPor: string
}

export interface MiOfertaApi {
  id: string
  estado: EstadoOfertaApi
  enviadaEn: string
  fechaLimite: string
  respondidaEn: string | null
  convocatoria: { id: string; nombre: string; programa: { codigo: string; nombre: string } }
  puedeResponder: boolean
}

export interface EntradaListaEspera {
  posicion: number
  postulacionId: string
  validadaEn: string
  postulante: PersonaApi
  ofertaPendienteId: string | null
}

export interface ResumenAdmisionesApi {
  convocatoria: { id: string; nombre: string; estado: EstadoConvocatoriaApi; programa: { id: string; codigo: string; nombre: string } }
  admiteDecisiones: boolean
  /** Último día permitido como fecha límite de una oferta (D-063). */
  fechaLimiteMaxima: string | null
  cupos: { total: number; asignados: number; reservadosPorOfertas: number; disponibles: number }
  validadasSinDecision: { postulacionId: string; validadaEn: string; postulante: PersonaApi }[]
  listaEspera: EntradaListaEspera[]
  ofertas: OfertaApi[]
  admitidas: { postulacionId: string; asignadaEn: string; ofertaId: string | null; postulante: PersonaApi }[]
}

export interface DecisionApi {
  id: string
  resultado: ResultadoAdmisionApi
  observaciones: string | null
  creadoEn: string
  responsable: string
}

// ------------------------------------------------------------------ errores

/** Mensajes en español para los códigos de error de admisiones (409 y 403). */
const MENSAJES_ERROR: Record<string, string> = {
  "sin-cupos": "No quedan cupos disponibles en esta convocatoria.",
  "motivo-salto-obligatorio": "Esta persona no es la primera de la lista de espera: escribe por qué se la salta.",
  "requiere-oferta": "Desde la lista de espera se admite mediante una oferta de vacante.",
  "oferta-vencida": "La oferta venció: ya no se puede responder.",
  "oferta-no-pendiente": "Esta oferta ya no está pendiente.",
  "convocatoria-no-admite": "Con la convocatoria en su estado actual ya no se puede realizar esta operación.",
  "cupos-ocupados": "Los cupos ya están ocupados: no se puede dejar la convocatoria con menos cupos que los asignados.",
  "no-en-lista": "Solo se ofrece una vacante a quien está en la lista de espera.",
  "oferta-pendiente": "Esta persona ya tiene una oferta pendiente.",
  "sin-cambio": "La postulación ya tiene esa decisión.",
  "no-validada": "Solo se decide sobre postulaciones validadas.",
  "fecha-limite-fuera-de-plazo": "La fecha límite debe ser, como máximo, el día anterior al inicio del curso.",
  "fecha-pasada": "La fecha límite debe ser posterior a hoy.",
  "usar-admisiones": "Las postulaciones validadas se deciden en Admisiones.",
  "solo-administrador": "Solo el administrador puede cambiar una decisión de admisión ya tomada.",
}

/** Mensaje para el usuario: el propio del código si lo conocemos y, si no, el que envía el backend. */
export function mensajeErrorAdmision(codigo: string, mensajeBackend: string): string {
  // El del backend nombra el estado concreto de la convocatoria.
  if (codigo === "convocatoria-no-admite" && mensajeBackend) return mensajeBackend
  return MENSAJES_ERROR[codigo] ?? mensajeBackend
}

// ------------------------------------------------------------------ fechas

const ZONA = ZONA_HORARIA
const fechaHoraEc = new Intl.DateTimeFormat(LOCALE, { timeZone: ZONA, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
const fechaEc = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" })

/** AAAA-MM-DD → DD/MM/AAAA. */
export function fechaDiaLegible(dia: string): string {
  const [a, m, d] = dia.split("-")
  return `${d}/${m}/${a}`
}

/** Instante ISO → «DD/MM/AAAA HH:mm» en hora de Ecuador. */
export function fechaHoraLegible(iso: string): string {
  return fechaHoraEc.format(new Date(iso)).replace(",", "")
}

/** Instante ISO → «DD/MM/AAAA» en hora de Ecuador. */
export function fechaCortaLegible(iso: string): string {
  return fechaDiaLegible(fechaEc.format(new Date(iso)))
}

/** Hoy como AAAA-MM-DD en hora de Ecuador (mínimo de la fecha límite de una oferta). */
export function hoyEcuador(ahora: Date = new Date()): string {
  return fechaEc.format(ahora)
}

/** Mañana como AAAA-MM-DD en hora de Ecuador: la fecha límite debe ser posterior a hoy. */
export function mananaEcuador(ahora: Date = new Date()): string {
  const [a, m, d] = hoyEcuador(ahora).split("-").map(Number)
  return new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10)
}

// ------------------------------------------------------------------ reglas de la interfaz

/** La interfaz solo ofrece lo que el backend admitiría; él vuelve a comprobar todo (D-052…D-057). */
export type EstadoDecidible = "validada" | "lista_espera" | "admitida"

/** Resultados que se pueden elegir desde cada estado, según el rol (D-055, D-056, D-057). */
export function resultadosPermitidos(actual: EstadoDecidible, esAdministrador: boolean): ResultadoAdmisionApi[] {
  if (actual === "validada") return ["admitida", "lista_espera", "no_admitida"]
  // Desde la lista nunca se pasa a Admitida sin oferta (D-055); bajarla a No admitida lo puede hacer el coordinador (D-057).
  if (actual === "lista_espera") return ["no_admitida"]
  // Cambiar una decisión ya tomada es del administrador (D-056).
  return esAdministrador ? ["lista_espera", "no_admitida"] : []
}

/** El motivo es obligatorio al no admitir y al cambiar una decisión ya tomada. */
export function motivoObligatorio(actual: EstadoDecidible, destino: ResultadoAdmisionApi): boolean {
  return destino === "no_admitida" || actual !== "validada"
}

/** Primera persona de la lista que todavía no tiene una oferta pendiente (D-053). */
export function primeraSinOferta(lista: EntradaListaEspera[]): EntradaListaEspera | undefined {
  return [...lista].sort((a, b) => a.posicion - b.posicion).find((e) => e.ofertaPendienteId === null)
}

/** Ofrecer a quien no es el primero exige explicar el salto (D-053). */
export function requiereMotivoSalto(lista: EntradaListaEspera[], postulacionId: string): boolean {
  const primera = primeraSinOferta(lista)
  return primera !== undefined && primera.postulacionId !== postulacionId
}

export const MOTIVO_MINIMO = 3
export const nombreCompleto = (p: PersonaApi) => `${p.nombres} ${p.apellidos}`
