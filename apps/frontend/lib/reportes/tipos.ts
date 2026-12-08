/** Tipos y utilidades de las pantallas de reportes (§17, D-345…D-356). Las definiciones vienen del backend. */
import { LOCALE } from "@/lib/config/region"
import { fechaAIso, fechaHoraGuayaquil, isoAFechaVista } from "@/lib/auditoria/tipos"

export type GrupoReporte = "admision" | "academico" | "seguimiento" | "personal"
export type TipoColumna = "texto" | "fecha" | "fechaHora" | "entero" | "nota" | "estado"
export type TipoFiltro = "programa" | "convocatoria" | "periodo" | "facultad" | "curso" | "asignatura" | "estado" | "fecha" | "booleano"

export interface ColumnaApi { clave: string; etiqueta: string; tipo: TipoColumna }
export interface FiltroDefinicionApi { clave: string; etiqueta: string; tipo: TipoFiltro; opciones?: { valor: string; etiqueta: string }[] }

export interface DefinicionReporteApi {
  tipo: string
  titulo: string
  descripcion: string
  grupo: GrupoReporte
  columnas: ColumnaApi[]
  filtros: FiltroDefinicionApi[]
  exportable: boolean
  incluyeIdentificacion: boolean
  disponible: boolean
  motivoNoDisponible: string | null
  pendientes: string[]
}

export type CeldaApi = string | number | null | { iso: string; texto: string; local?: string }
export type FilaApi = Record<string, CeldaApi>

export type AlcanceApi = { tipo: "institucional" } | { tipo: "programas"; programas: { id: string; codigo: string; nombre: string }[] } | { tipo: "asignaciones" }

export interface PaginaReporteApi {
  reporte: string
  titulo: string
  columnas: ColumnaApi[]
  filas: FilaApi[]
  total: number
  pagina: number
  tamano: number
  generadoEn: { iso: string; texto: string; local?: string }
  alcance: AlcanceApi
  filtros: Record<string, string | boolean>
  pendientes: string[]
  exportable: boolean
}

export const GRUPOS: { clave: GrupoReporte; etiqueta: string }[] = [
  { clave: "admision", etiqueta: "Admisión" },
  { clave: "academico", etiqueta: "Académico" },
  { clave: "seguimiento", etiqueta: "Seguimiento" },
  { clave: "personal", etiqueta: "Personal" },
]

export const agruparReportes = (reportes: DefinicionReporteApi[]) =>
  GRUPOS.map((g) => ({ ...g, reportes: reportes.filter((r) => r.grupo === g.clave) })).filter((g) => g.reportes.length > 0)

export type FiltrosReporte = Record<string, string>
export type ErroresReporte = Record<string, string>

const IDENTIFICADOR = /^[A-Za-z0-9_-]{1,40}$/
const CLAVE_ESTADO = /^[A-Za-z0-9_.-]{1,30}$/

const uno = (v: unknown): string => {
  const x = Array.isArray(v) ? v[0] : v
  // eslint-disable-next-line no-control-regex
  return typeof x === "string" ? x.replace(/[\u0000-\u001f\u007f]/g, "").trim() : ""
}

/** Número de página (entero ≥ 1); cualquier otra cosa es la primera. */
export function paginaDeConsulta(v: unknown): number {
  const s = uno(v)
  if (!/^\d{1,7}$/.test(s)) return 1
  const n = Number(s)
  return n >= 1 ? n : 1
}

/**
 * Filtros de la URL según los que declara el reporte: se ignoran los desconocidos y los vacíos; los inválidos se
 * descartan y se informan en `errores`. Las fechas se guardan como AAAA-MM-DD.
 */
export function filtrosDeConsulta(q: Record<string, unknown>, definidos: FiltroDefinicionApi[]): { filtros: FiltrosReporte; errores: ErroresReporte } {
  const filtros: FiltrosReporte = {}
  const errores: ErroresReporte = {}
  for (const d of definidos) {
    const v = uno(q[d.clave])
    if (!v) continue
    if (d.tipo === "fecha") {
      const iso = fechaAIso(v)
      if (iso) filtros[d.clave] = iso
      else errores[d.clave] = `La fecha «${d.etiqueta}» no es válida. Usa el formato DD/MM/AAAA.`
    } else if (d.tipo === "booleano") {
      if (v === "true") filtros[d.clave] = "true"
      else if (v !== "false") errores[d.clave] = `«${d.etiqueta}» no es válido.`
    } else if (d.tipo === "estado") {
      const permitido = d.opciones ? d.opciones.some((o) => o.valor === v) : CLAVE_ESTADO.test(v)
      if (permitido) filtros[d.clave] = v
      else errores[d.clave] = `«${d.etiqueta}» no es válido.`
    } else if (IDENTIFICADOR.test(v)) filtros[d.clave] = v
    else errores[d.clave] = `«${d.etiqueta}» no es válido.`
  }
  if (filtros.desde && filtros.hasta && filtros.desde > filtros.hasta && !errores.hasta) errores.hasta = "La fecha «Hasta» no puede ser anterior a «Desde»."
  return { filtros, errores }
}

/** Parámetros de la consulta sin valores vacíos (el backend rechaza los vacíos y los desconocidos). */
export function parametrosReporte(filtros: FiltrosReporte, pagina?: number): URLSearchParams {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(filtros)) if (v) p.set(k, v)
  if (pagina && pagina > 1) p.set("pagina", String(pagina))
  return p
}

export function hrefReporte(tipo: string, filtros: FiltrosReporte, pagina?: number): string {
  const q = parametrosReporte(filtros, pagina).toString()
  const base = `/reportes/${encodeURIComponent(tipo)}`
  return q ? `${base}?${q}` : base
}

export const totalPaginas = (total: number, tamano: number): number => Math.max(1, Math.ceil(total / Math.max(1, tamano)))

/** Páginas anterior y siguiente (null si no existen). */
export function vecinas(pagina: number, total: number, tamano: number): { anterior: number | null; siguiente: number | null } {
  const ultima = totalPaginas(total, tamano)
  return { anterior: pagina > 1 ? Math.min(pagina - 1, ultima) : null, siguiente: pagina < ultima ? pagina + 1 : null }
}

const fmtNota = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Texto visible de una celda según el tipo de su columna; vacío es «—». */
export function textoCelda(valor: CeldaApi | undefined, tipo: TipoColumna): string {
  if (valor === null || valor === undefined || valor === "") return "—"
  if (typeof valor === "object") {
    if (tipo === "fechaHora") return valor.texto || fechaHoraGuayaquil(valor.iso)
    return valor.texto || isoAFechaVista(valor.iso) || "—"
  }
  if (tipo === "nota" && typeof valor === "number") return fmtNota.format(valor)
  return String(valor)
}

/** Títulos de los reportes (iguales a los del backend) para las migas de pan y el título del documento. */
export const TITULOS_REPORTE: Record<string, string> = {
  programas: "Programas",
  convocatorias: "Convocatorias",
  postulaciones: "Postulaciones",
  "documentos-pendientes": "Documentos pendientes",
  admisiones: "Admisiones",
  "listas-espera": "Listas de espera",
  matriculas: "Matrículas",
  cursos: "Cursos",
  estudiantes: "Estudiantes",
  actividades: "Actividades",
  evaluaciones: "Evaluaciones",
  calificaciones: "Calificaciones",
  seguimiento: "Seguimiento académico",
  riesgos: "Riesgos",
  tutores: "Tutores y asignaciones",
}

export const esNumerica = (tipo: TipoColumna) => tipo === "entero" || tipo === "nota"

export const textoAlcance = (a: AlcanceApi): string =>
  a.tipo === "institucional"
    ? "Alcance: toda la institución."
    : a.tipo === "asignaciones"
      ? "Alcance: tus cursos y asignaturas con asignación activa."
      : a.programas.length > 0
        ? `Alcance: programas que coordinas (${a.programas.map((p) => p.codigo || p.nombre).join(", ")}).`
        : "Alcance: programas que coordinas (ninguno asignado)."

export const textoResultados = (total: number) => `${total} ${total === 1 ? "resultado" : "resultados"}`

/** Formatos de exportación (D-345) y límites técnicos de filas por archivo (D-349; no son objetivos de rendimiento, §23). */
export type FormatoExportacion = "xlsx" | "pdf"
export const FORMATOS_EXPORTACION: Record<FormatoExportacion, { etiqueta: string; limite: number }> = {
  xlsx: { etiqueta: "Excel", limite: 10_000 },
  pdf: { etiqueta: "PDF", limite: 2_000 },
}

const TIPO_REPORTE = /^[a-z-]{3,30}$/
const CLAVES_EXPORTACION = ["programaId", "convocatoriaId", "periodoId", "facultadId", "cursoId", "asignaturaId", "estado", "resultado", "desde", "hasta", "incluirRetiradas"] as const
const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/

/** ¿Es un tipo de reporte con forma válida? El backend decide cuáles existen. */
export const tipoReporteValido = (tipo: string) => TIPO_REPORTE.test(tipo)

/**
 * Filtros que se reenvían al exportar: solo los conocidos y con forma válida (el backend vuelve a validarlos contra el reporte).
 * Los desconocidos y los vacíos se descartan; `pagina` y `tamano` nunca pasan.
 */
export function filtrosDeExportacion(q: URLSearchParams): FiltrosReporte {
  const filtros: FiltrosReporte = {}
  for (const clave of CLAVES_EXPORTACION) {
    const v = (q.get(clave) ?? "").trim()
    if (!v) continue
    const bien = clave === "desde" || clave === "hasta" ? FECHA_ISO.test(v) : clave === "incluirRetiradas" ? v === "true" || v === "false" : clave === "estado" || clave === "resultado" ? CLAVE_ESTADO.test(v) : IDENTIFICADOR.test(v)
    if (bien) filtros[clave] = v
  }
  return filtros
}

/** Enlace de descarga del navegador hacia el manejador `/descargas/reportes/<tipo>` con los filtros aplicados. */
export function urlExportacionReporte(tipo: string, formato: FormatoExportacion, filtros: FiltrosReporte): string {
  const p = new URLSearchParams({ formato })
  for (const [k, v] of parametrosReporte(filtros)) p.set(k, v)
  return `/descargas/reportes/${encodeURIComponent(tipo)}?${p.toString()}`
}

/** Nombre de archivo de un `Content-Disposition` (`filename*` UTF-8 o `filename`); null si no viene o no es seguro. */
export function nombreDeContentDisposition(cabecera: string | null): string | null {
  if (!cabecera) return null
  let nombre: string | null = null
  const ext = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(cabecera)
  if (ext) {
    try {
      nombre = decodeURIComponent(ext[1].trim())
    } catch {
      nombre = null
    }
  }
  if (!nombre) nombre = /filename\s*=\s*"([^"]+)"/i.exec(cabecera)?.[1] ?? /filename\s*=\s*([^;\s]+)/i.exec(cabecera)?.[1] ?? null
  if (!nombre) return null
  const limpio = nombre.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim()
  return limpio || null
}
