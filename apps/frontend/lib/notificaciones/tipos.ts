/**
 * Tipos, adaptadores defensivos y textos de las notificaciones internas (§14, D-290…D-305).
 * Sin dependencias de servidor. Lo que llega del backend no se da por bueno: se normaliza y el enlace
 * se valida como ruta interna antes de usarlo.
 */
import { idValido, type FechaHoraApi } from "@/lib/actividades/tipos"

export { idValido }

export const CATEGORIAS = [
  "postulaciones_nuevas",
  "documentos_pendientes",
  "solicitudes_correccion",
  "cambios_estado_postulacion",
  "admisiones",
  "matriculas",
  "vencimientos",
  "actividades_nuevas",
  "entregas_pendientes",
  "calificaciones",
  "publicacion_resultados",
  "seguimiento_academico",
  "compromisos",
  "eventos_relevantes_curso",
] as const
export type CategoriaNotificacionApi = (typeof CATEGORIAS)[number]

export const etiquetaCategoria: Record<CategoriaNotificacionApi, string> = {
  postulaciones_nuevas: "Postulaciones nuevas",
  documentos_pendientes: "Documentos pendientes",
  solicitudes_correccion: "Solicitudes de corrección",
  cambios_estado_postulacion: "Cambios de estado de la postulación",
  admisiones: "Admisiones",
  matriculas: "Matrículas",
  vencimientos: "Vencimientos",
  actividades_nuevas: "Actividades nuevas",
  entregas_pendientes: "Entregas pendientes",
  calificaciones: "Calificaciones",
  publicacion_resultados: "Publicación de resultados",
  seguimiento_academico: "Seguimiento académico",
  compromisos: "Compromisos",
  eventos_relevantes_curso: "Eventos del curso",
}

/** Una categoría desconocida (el backend puede ser más nuevo) se muestra como «Notificación». */
export const textoCategoria = (c: string): string => (Object.hasOwn(etiquetaCategoria, c) ? etiquetaCategoria[c as CategoriaNotificacionApi] : "Notificación")

export interface NotificacionApi {
  id: string
  tipo: string
  categoria: string
  titulo: string
  cuerpo: string
  /** Ya validado como ruta interna; null si no lleva enlace o no es de fiar. */
  enlace: string | null
  creadaEn: FechaHoraApi | null
  leida: boolean
}

export interface PaginaNotificacionesApi {
  notificaciones: NotificacionApi[]
  total: number
  pagina: number
  tamano: number
}

export const TAMANO_PAGINA = 20
export const TAMANO_PANEL = 5
export const MAX_INSIGNIA = 99

// ------------------------------------------------------------------ enlaces
/**
 * Solo rutas internas: empieza por «/», no por «//», sin «:» ni «\», sin espacios ni caracteres de
 * control y sin segmentos «..» o «.». Todo lo demás se descarta (redirección abierta).
 */
export function enlaceInterno(valor: unknown): string | null {
  if (typeof valor !== "string" || valor.length === 0 || valor.length > 500) return null
  if (!valor.startsWith("/") || valor.startsWith("//")) return null
  if (/[:\\\s\u0000-\u001f\u007f]/.test(valor)) return null
  const ruta = valor.split(/[?#]/)[0]
  if (ruta.split("/").some((s) => s === ".." || s === ".")) return null
  // Una codificación de «..», «\» o «:» tampoco pasa.
  if (/%(2e|5c|3a|2f%2f)/i.test(valor)) return null
  return valor
}

// ------------------------------------------------------------------ adaptadores
const esObjeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x)
const texto = (x: unknown): string => (typeof x === "string" ? x : "")
const entero = (x: unknown, defecto: number): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.floor(x) : defecto)

function aFecha(x: unknown): FechaHoraApi | null {
  return esObjeto(x) && typeof x.texto === "string" ? { iso: texto(x.iso), texto: x.texto, local: texto(x.local) } : null
}

export function aNotificacion(x: unknown): NotificacionApi | null {
  if (!esObjeto(x) || !idValido(x.id)) return null
  return {
    id: x.id,
    tipo: texto(x.tipo),
    categoria: texto(x.categoria),
    titulo: texto(x.titulo) || "Notificación",
    cuerpo: texto(x.cuerpo),
    enlace: enlaceInterno(x.enlace),
    creadaEn: aFecha(x.creadaEn),
    leida: x.leida === true,
  }
}

export function aPaginaNotificaciones(x: unknown): PaginaNotificacionesApi | null {
  if (!esObjeto(x)) return null
  const lista = Array.isArray(x.notificaciones) ? x.notificaciones.map(aNotificacion).filter((n): n is NotificacionApi => n !== null) : []
  return { notificaciones: lista, total: entero(x.total, lista.length), pagina: Math.max(1, entero(x.pagina, 1)), tamano: Math.max(1, entero(x.tamano, TAMANO_PAGINA)) }
}

export function aContador(x: unknown): number | null {
  return esObjeto(x) && typeof x.sinLeer === "number" && Number.isFinite(x.sinLeer) && x.sinLeer >= 0 ? Math.floor(x.sinLeer) : null
}

// ------------------------------------------------------------------ textos
/** Insignia de la campana: vacía sin pendientes y «99+» por encima de 99. */
export const textoInsignia = (n: number): string => (n <= 0 ? "" : n > MAX_INSIGNIA ? `${MAX_INSIGNIA}+` : String(n))

/** Nombre accesible de la campana. */
export function nombreCampana(n: number | null): string {
  if (n === null) return "Notificaciones"
  if (n <= 0) return "Notificaciones, sin notificaciones nuevas"
  return `Notificaciones, ${n > MAX_INSIGNIA ? `más de ${MAX_INSIGNIA}` : n} sin leer`
}

// ------------------------------------------------------------------ bandeja
export const paginaDeConsulta = (v: unknown): number => {
  const n = typeof v === "string" && /^\d{1,6}$/.test(v) ? Number(v) : 1
  return n >= 1 ? n : 1
}
export const soloNoLeidasDeConsulta = (v: unknown): boolean => (Array.isArray(v) ? v[0] : v) === "1"
export const totalPaginas = (total: number, tamano: number) => Math.max(1, Math.ceil(total / Math.max(1, tamano)))
export const textoPagina = (pagina: number, total: number, tamano: number) => `Página ${pagina} de ${totalPaginas(total, tamano)}`

/** Dirección de la bandeja con su filtro y página en la URL. */
export function hrefBandeja(soloNoLeidas: boolean, pagina: number): string {
  const p = new URLSearchParams()
  if (soloNoLeidas) p.set("sin-leer", "1")
  if (pagina > 1) p.set("pagina", String(pagina))
  const q = p.toString()
  return q ? `/notificaciones?${q}` : "/notificaciones"
}
