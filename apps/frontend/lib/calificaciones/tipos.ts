/** Tipos, adaptadores, aritmética en centésimas, validación y mensajes de las plantillas institucionales de calificación (§12.1, D-262…D-263). Sin dependencias de servidor. */

export const MAX_NOMBRE = 100
export const MAX_CATEGORIAS = 20
/** La suma exacta que exige activar una plantilla, en centésimas. */
export const TOTAL_CENTESIMAS = 10_000
const MIN_CENTESIMAS = 1
const MAX_CENTESIMAS = 10_000

export type EstadoPlantilla = "activa" | "inactiva"

export interface CategoriaPlantillaApi {
  id: string
  nombre: string
  /** Texto decimal del backend, p. ej. «33.33». */
  puntos: string
  orden: number
}

export interface PlantillaApi {
  id: string
  nombre: string
  estado: EstadoPlantilla
  version: number
  totalPuntos: string
  categorias: CategoriaPlantillaApi[]
  creadoEn: string | null
  actualizadoEn: string | null
}

export interface PlantillasApi {
  plantillas: PlantillaApi[]
}

// ------------------------------------------------------------------ centésimas (enteros: sin errores de coma flotante)
/** «33.33» o 33.33 → 3333. Devuelve `null` si no es un decimal no negativo con hasta 2 decimales. */
export function aCentesimas(valor: unknown): number | null {
  const texto = typeof valor === "number" && Number.isFinite(valor) ? String(valor) : typeof valor === "string" ? valor.trim() : ""
  const m = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(texto)
  if (!m) return null
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0")
}

/** Lo que escribe la persona: acepta coma o punto decimal, máximo 2 decimales. «6,67» → 667. */
export function leerPuntos(texto: unknown): number | null {
  if (typeof texto !== "string") return null
  return aCentesimas(texto.trim().replace(",", "."))
}

export function sumarCentesimas(valores: Array<number | null>): number {
  return valores.reduce<number>((t, v) => t + (v ?? 0), 0)
}

/** 3333 → «33,33»; 2000 → «20»; 2050 → «20,50». Coma decimal es-EC. */
export function textoCentesimas(c: number): string {
  const entero = Math.trunc(c / 100)
  const dec = Math.abs(c % 100)
  return dec === 0 ? String(entero) : `${entero},${String(dec).padStart(2, "0")}`
}

/** Puntos del backend («33.33») para mostrar con coma decimal. */
export function textoPuntosApi(puntos: string): string {
  const c = aCentesimas(puntos)
  return c === null ? "—" : textoCentesimas(c)
}

// ------------------------------------------------------------------ adaptadores defensivos
const texto = (v: unknown, respaldo = "") => (typeof v === "string" ? v : respaldo)
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

export function aCategoria(x: unknown, i = 0): CategoriaPlantillaApi {
  const c = (x && typeof x === "object" ? x : {}) as Record<string, unknown>
  const puntos = aCentesimas(c.puntos)
  return {
    id: texto(c.id, `categoria-${i}`),
    nombre: texto(c.nombre),
    puntos: puntos === null ? "0.00" : (puntos / 100).toFixed(2),
    orden: typeof c.orden === "number" ? c.orden : i,
  }
}

export function aPlantilla(x: unknown): PlantillaApi {
  const p = (x && typeof x === "object" ? x : {}) as Record<string, unknown>
  const categorias = lista(p.categorias).map(aCategoria).sort((a, b) => a.orden - b.orden)
  const total = aCentesimas(p.totalPuntos) ?? sumarCentesimas(categorias.map((c) => aCentesimas(c.puntos)))
  return {
    id: texto(p.id),
    nombre: texto(p.nombre),
    estado: p.estado === "activa" ? "activa" : "inactiva",
    version: typeof p.version === "number" ? p.version : 1,
    totalPuntos: (total / 100).toFixed(2),
    categorias,
    creadoEn: typeof p.creadoEn === "string" ? p.creadoEn : null,
    actualizadoEn: typeof p.actualizadoEn === "string" ? p.actualizadoEn : null,
  }
}

export function aPlantillas(x: unknown): PlantillasApi {
  const d = (x && typeof x === "object" ? x : {}) as Record<string, unknown>
  return { plantillas: lista(d.plantillas).map(aPlantilla) }
}

export const sumaDePlantilla = (p: PlantillaApi) => aCentesimas(p.totalPuntos) ?? 0
export const sumaEs100 = (centesimas: number) => centesimas === TOTAL_CENTESIMAS

// ------------------------------------------------------------------ formulario
export interface CategoriaFormulario {
  /** Clave estable para React; no se envía. */
  clave: string
  nombre: string
  puntos: string
}
export interface FormularioPlantilla {
  nombre: string
  categorias: CategoriaFormulario[]
}

const normalizar = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase()

export interface ErroresPlantilla {
  nombre: string | null
  general: string | null
  categorias: Array<{ nombre: string | null; puntos: string | null }>
}

/** Primer problema de cada campo. No exige que la suma sea 100: una plantilla inactiva puede guardarse incompleta (§12.1). */
export function validarPlantilla(f: FormularioPlantilla): ErroresPlantilla & { ok: boolean } {
  const nombre = f.nombre.trim() ? (f.nombre.trim().length > MAX_NOMBRE ? `El nombre admite hasta ${MAX_NOMBRE} caracteres.` : null) : "Escribe el nombre de la plantilla."
  let general: string | null = null
  if (f.categorias.length < 1) general = "Añade al menos una categoría."
  else if (f.categorias.length > MAX_CATEGORIAS) general = `Una plantilla admite hasta ${MAX_CATEGORIAS} categorías.`
  const vistos = new Map<string, number>()
  const categorias = f.categorias.map((c) => {
    const n = c.nombre.trim()
    const clave = normalizar(c.nombre)
    let errNombre: string | null = null
    if (!n) errNombre = "Escribe el nombre de la categoría."
    else if (n.length > MAX_NOMBRE) errNombre = `El nombre admite hasta ${MAX_NOMBRE} caracteres.`
    else if (vistos.has(clave)) errNombre = "Ya hay otra categoría con este nombre."
    if (n) vistos.set(clave, (vistos.get(clave) ?? 0) + 1)
    const p = leerPuntos(c.puntos)
    const errPuntos = p === null ? "Escribe puntos con hasta 2 decimales." : p < MIN_CENTESIMAS || p > MAX_CENTESIMAS ? "Los puntos van de 0,01 a 100." : null
    return { nombre: errNombre, puntos: errPuntos }
  })
  const ok = !nombre && !general && categorias.every((c) => !c.nombre && !c.puntos)
  return { ok, nombre, general, categorias }
}

export function primerProblema(v: ErroresPlantilla): string {
  return v.nombre ?? v.general ?? v.categorias.map((c) => c.nombre ?? c.puntos).find(Boolean) ?? "Revisa los datos."
}

export interface CuerpoPlantilla {
  nombre: string
  categorias: Array<{ nombre: string; puntos: number }>
}

/** Cuerpo exacto que se envía al backend (solo campos conocidos; puntos como número con 2 decimales). */
export function cuerpoPlantilla(f: FormularioPlantilla): CuerpoPlantilla {
  return {
    nombre: f.nombre.trim(),
    categorias: f.categorias.map((c) => ({ nombre: c.nombre.trim(), puntos: (leerPuntos(c.puntos) ?? 0) / 100 })),
  }
}

export function formularioDe(p: PlantillaApi | null): FormularioPlantilla {
  if (!p) return { nombre: "", categorias: [{ clave: "c0", nombre: "", puntos: "" }] }
  return { nombre: p.nombre, categorias: p.categorias.map((c, i) => ({ clave: `c${i}`, nombre: c.nombre, puntos: textoPuntosApi(c.puntos) })) }
}

// ------------------------------------------------------------------ mensajes
const MENSAJES_ERROR: Record<string, string> = {
  "sin-permiso": "Tu sesión no tiene permiso para gestionar las plantillas de calificación.",
  "nombre-vacio": "Escribe el nombre de la plantilla y de cada categoría.",
  "categoria-duplicada": "Hay categorías con el mismo nombre. Cada nombre debe ser distinto.",
  "ya-activa": "La plantilla ya está activa. Actualiza la página.",
  "ya-inactiva": "La plantilla ya está inactiva. Actualiza la página.",
  "no-encontrada": "La plantilla ya no existe. Actualiza la página.",
  "no-disponible": "El servicio no responde en este momento. Inténtalo de nuevo.",
}
/** Códigos cuyo mensaje trae un dato del servidor (la suma actual): se muestra el del backend. */
export const CODIGOS_CON_MENSAJE_DEL_SERVIDOR = ["suma-distinta-de-100"] as const

export function mensajeErrorPlantilla(codigo: string, mensajeBackend: string): string {
  if ((CODIGOS_CON_MENSAJE_DEL_SERVIDOR as readonly string[]).includes(codigo)) return mensajeBackend
  return MENSAJES_ERROR[codigo] ?? mensajeBackend
}

export const AVISO_EDICION = "Editar una plantilla no cambia los planes de calificación que ya la usan: cada plan conserva su propia copia de las categorías (D-263)."
