/** Tipos y utilidades de la pantalla de auditoría (§16, D-326…D-341). El catálogo de acciones y recursos viene del backend. */
import { ZONA_HORARIA } from "@/lib/config/region"

export interface CategoriaAuditoriaApi { clave: string; etiqueta: string }
export interface AccionAuditoriaApi { clave: string; etiqueta: string; categoria: string }
export interface RecursoAuditoriaApi { clave: string; etiqueta: string }
export interface CatalogoAuditoriaApi {
  categorias: CategoriaAuditoriaApi[]
  acciones: AccionAuditoriaApi[]
  recursos: RecursoAuditoriaApi[]
  /** Qué eventos ve quien consulta; si falta se asume el alcance restrictivo. */
  alcance?: "global" | "programas"
}

export interface EventoAuditoriaApi {
  id: string
  fecha: { iso: string; texto: string; local?: string }
  actor: { id: string; nombre: string; correo: string } | null
  accion: string
  accionEtiqueta: string
  categoria: string
  categoriaEtiqueta: string
  recurso: string
  recursoEtiqueta: string
  recursoId: string | null
  programa: { id: string; codigo: string | null; nombre: string | null } | null
  motivo: string | null
  /** Solo la administración los recibe (D-337); pueden faltar o ser null. */
  direccionIp?: string | null
  agenteUsuario?: string | null
}

export interface EventoDetalleApi extends EventoAuditoriaApi {
  valorAnterior: unknown
  valorNuevo: unknown
}

export interface PaginaAuditoriaApi {
  eventos: EventoAuditoriaApi[]
  siguiente: string | null
}

export interface FiltroAuditoria {
  /** AAAA-MM-DD */
  desde?: string
  hasta?: string
  categoria?: string
  accion?: string
  recurso?: string
  recursoId?: string
  programaId?: string
  actor?: string
  origen?: "usuario" | "sistema"
  cursor?: string
}

export type CampoFiltro = keyof FiltroAuditoria
export type ErroresFiltro = Partial<Record<CampoFiltro, string>>

const CLAVE = /^[a-z0-9_.]{1,80}$/
const IDENTIFICADOR = /^[A-Za-z0-9_-]{1,40}$/
const CURSOR = /^[A-Za-z0-9_=-]{1,200}$/

/** Convierte AAAA-MM-DD o DD/MM/AAAA a AAAA-MM-DD si es una fecha real; si no, null. */
export function fechaAIso(valor: string): string | null {
  const v = valor.trim()
  let a: string, m: string, d: string
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v)
  if (iso) [, a, m, d] = iso
  else if (dmy) [, d, m, a] = dmy
  else return null
  const f = new Date(Date.UTC(Number(a), Number(m) - 1, Number(d)))
  if (f.getUTCFullYear() !== Number(a) || f.getUTCMonth() !== Number(m) - 1 || f.getUTCDate() !== Number(d)) return null
  return `${a}-${m}-${d}`
}

/** AAAA-MM-DD a DD/MM/AAAA (vacío si no es válida). */
export function isoAFechaVista(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ""
}

const uno = (v: unknown): string => {
  const x = Array.isArray(v) ? v[0] : v
  // eslint-disable-next-line no-control-regex
  return typeof x === "string" ? x.replace(/[\u0000-\u001f\u007f]/g, "").trim() : ""
}

/** Filtros desde la URL: valores vacíos se descartan; los inválidos se descartan y se informan en `errores`. */
export function filtroDeConsulta(q: Record<string, unknown>): { filtro: FiltroAuditoria; errores: ErroresFiltro } {
  const filtro: FiltroAuditoria = {}
  const errores: ErroresFiltro = {}
  for (const [campo, nombre] of [["desde", "Desde"], ["hasta", "Hasta"]] as const) {
    const v = uno(q[campo])
    if (!v) continue
    const iso = fechaAIso(v)
    if (iso) filtro[campo] = iso
    else errores[campo] = `La fecha «${nombre}» no es válida. Usa el formato DD/MM/AAAA.`
  }
  if (filtro.desde && filtro.hasta && filtro.desde > filtro.hasta) errores.hasta = "La fecha «Hasta» no puede ser anterior a «Desde»."
  for (const [campo, nombre] of [["categoria", "La categoría"], ["accion", "La acción"], ["recurso", "El recurso"]] as const) {
    const v = uno(q[campo])
    if (!v) continue
    if (CLAVE.test(v)) filtro[campo] = v
    else errores[campo] = `${nombre} no es válido.`
  }
  for (const [campo, nombre] of [["recursoId", "El identificador"], ["programaId", "El programa"]] as const) {
    const v = uno(q[campo])
    if (!v) continue
    if (IDENTIFICADOR.test(v)) filtro[campo] = v
    else errores[campo] = `${nombre} no es válido.`
  }
  const actor = uno(q.actor)
  if (actor) {
    if (actor.length <= 254) filtro.actor = actor
    else errores.actor = "El correo es demasiado largo."
  }
  const origen = uno(q.origen)
  if (origen === "usuario" || origen === "sistema") filtro.origen = origen
  else if (origen) errores.origen = "El origen debe ser «Usuario» o «Sistema»."
  const cursor = uno(q.cursor)
  if (cursor && CURSOR.test(cursor)) filtro.cursor = cursor
  return { filtro, errores }
}

/** Parámetros sin valores vacíos: el backend rechaza los parámetros desconocidos y no necesita los vacíos. */
export function parametrosAuditoria(f: FiltroAuditoria, cursor: string | undefined = f.cursor): URLSearchParams {
  const p = new URLSearchParams()
  for (const k of ["desde", "hasta", "categoria", "accion", "recurso", "recursoId", "programaId", "actor", "origen"] as const) {
    const v = f[k]
    if (v) p.set(k, v)
  }
  if (cursor) p.set("cursor", cursor)
  return p
}

/** Enlace de la lista con los filtros (y, si se indica, otro cursor). */
export function hrefAuditoria(f: FiltroAuditoria, cursor?: string): string {
  const q = parametrosAuditoria(f, cursor).toString()
  return q ? `/auditoria?${q}` : "/auditoria"
}

export const hayFiltros = (f: FiltroAuditoria): boolean => Object.keys(f).some((k) => k !== "cursor")

/** Destino de «Volver a la auditoría»: solo la lista (/auditoria con o sin consulta); cualquier otra cosa vuelve a /auditoria. */
export function volverSeguro(valor: unknown): string {
  const v = Array.isArray(valor) ? valor[0] : valor
  if (typeof v !== "string" || v.length > 2000) return "/auditoria"
  if (v !== "/auditoria" && !v.startsWith("/auditoria?")) return "/auditoria"
  // eslint-disable-next-line no-control-regex
  if (v.includes("//") || v.includes("\\") || /[\u0000-\u001f\u007f]/.test(v)) return "/auditoria"
  try {
    const u = new URL(v, "http://local.invalid")
    return u.origin === "http://local.invalid" && u.pathname === "/auditoria" ? v : "/auditoria"
  } catch {
    return "/auditoria"
  }
}

const ZONA = ZONA_HORARIA
const fmtFechaHora = new Intl.DateTimeFormat("en-GB", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })

/** Fecha ISO con hora a «DD/MM/AAAA HH:mm» en la zona horaria configurada. */
export function fechaHoraGuayaquil(iso: string): string {
  const f = new Date(iso)
  if (Number.isNaN(f.getTime())) return iso
  const p = Object.fromEntries(fmtFechaHora.formatToParts(f).map((x) => [x.type, x.value]))
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

/** Programa de un evento: «código · nombre» o, si fue eliminado (código y nombre null), «Programa eliminado» y su id. */
export function programaVista(p: EventoAuditoriaApi["programa"]): { tipo: "ninguno" } | { tipo: "texto"; texto: string } | { tipo: "eliminado"; id: string } {
  if (!p) return { tipo: "ninguno" }
  const texto = [p.codigo, p.nombre].filter(Boolean).join(" · ")
  return texto ? { tipo: "texto", texto } : { tipo: "eliminado", id: p.id }
}

/** Valida que la acción pertenezca a la categoría elegida (según el catálogo). Devuelve el mensaje de error o null. */
export function errorAccionCategoria(filtro: FiltroAuditoria, catalogo: CatalogoAuditoriaApi): string | null {
  if (!filtro.accion || !filtro.categoria) return null
  const a = catalogo.acciones.find((x) => x.clave === filtro.accion)
  return a && a.categoria !== filtro.categoria ? "La acción elegida no pertenece a la categoría elegida." : null
}

export type ValorVista = { tipo: "texto"; texto: string } | { tipo: "json"; texto: string }

const ISO_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

/** Reemplaza las fechas ISO con hora de un valor anidado por DD/MM/AAAA HH:mm (Guayaquil). */
function conFechasLegibles(v: unknown): unknown {
  if (typeof v === "string") return ISO_HORA.test(v) ? fechaHoraGuayaquil(v) : v
  if (Array.isArray(v)) return v.map(conFechasLegibles)
  if (esObjeto(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, conFechasLegibles(x)]))
  return v
}

export function valorVista(v: unknown): ValorVista {
  if (v === null || v === undefined) return { tipo: "texto", texto: "—" }
  if (typeof v === "boolean") return { tipo: "texto", texto: v ? "Sí" : "No" }
  if (typeof v === "string") {
    if (v === "") return { tipo: "texto", texto: "(vacío)" }
    if (ISO_HORA.test(v)) return { tipo: "texto", texto: fechaHoraGuayaquil(v) }
    const dia = /^(\d{4})-(\d{2})-(\d{2})$/.test(v) ? fechaAIso(v) : null
    return { tipo: "texto", texto: dia ? isoAFechaVista(dia) : v }
  }
  if (typeof v === "object") return { tipo: "json", texto: JSON.stringify(conFechasLegibles(v), null, 2) }
  return { tipo: "texto", texto: String(v) }
}

export interface FilaDiferencia {
  campo: string
  anterior: ValorVista
  nuevo: ValorVista
  cambio: boolean
}

function estable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(estable).join(",")}]`
  if (esObjeto(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${estable(v[k])}`).join(",")}}`
  return JSON.stringify(v ?? null)
}

/** Compara el valor anterior y el nuevo campo por campo. Si no son objetos, una sola fila «Valor». */
export function diferencias(anterior: unknown, nuevo: unknown): FilaDiferencia[] {
  const a = esObjeto(anterior) ? anterior : null
  const n = esObjeto(nuevo) ? nuevo : null
  const fila = (campo: string, x: unknown, y: unknown): FilaDiferencia => ({ campo, anterior: valorVista(x), nuevo: valorVista(y), cambio: estable(x) !== estable(y) })
  if ((a || n) && (a || anterior == null) && (n || nuevo == null)) {
    const campos = [...new Set([...Object.keys(a ?? {}), ...Object.keys(n ?? {})])].sort((p, q) => p.localeCompare(q, "es"))
    return campos.map((c) => fila(c, a?.[c], n?.[c]))
  }
  if (anterior == null && nuevo == null) return []
  return [fila("Valor", anterior, nuevo)]
}
