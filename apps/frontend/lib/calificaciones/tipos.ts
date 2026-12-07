/** Tipos, adaptadores, aritmética en centésimas, validación y mensajes de las plantillas institucionales de calificación (§12.1, D-262…D-263). Sin dependencias de servidor. */

import { ZONA_HORARIA, LOCALE } from "@/lib/config/region"
import type { EstadoCursoApi } from "@/lib/cursos/tipos"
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

/** 3333 → «33,33»; 2000 → «20»; 2050 → «20,50». Coma decimal la región configurada. */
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

// =================================================================== Plan de calificación y ponderaciones (§12.2, D-264…D-273)
export type TipoElemento = "actividad" | "evaluacion"
export const ETIQUETA_TIPO: Record<TipoElemento, string> = { actividad: "Actividad", evaluacion: "Evaluación" }
export const MIN_MOTIVO = 3
export const MAX_MOTIVO = 2000

export interface ElementoApi {
  tipo: TipoElemento
  id: string
  titulo: string
  estado: string
  invalidada: boolean
  calificacionesPublicadas: boolean
}
export interface PonderacionApi {
  id: string
  categoriaPlanId: string
  puntos: string
  version: number
  liberada: boolean
  creadoEn: string | null
  actualizadoEn: string | null
  elemento: ElementoApi
}
export interface CategoriaPlanApi {
  id: string
  nombre: string
  puntos: string
  orden: number
  usados: string
  disponibles: string
  liberados: string
  liberadosPendientes: string
  ponderaciones: PonderacionApi[]
}
export interface PlanApi {
  id: string
  plantilla: { id: string; nombre: string; versionActual: number }
  versionPlantilla: number
  totalPuntos: string
  usados: string
  disponibles: string
  liberados: string
  completo: boolean
  categorias: CategoriaPlanApi[]
}
export interface SinPonderarApi extends ElementoApi {
  /** Propuesta de la sustituta (D-266): precarga el formulario. */
  propuesta: { categoriaPlanId: string; categoria: string; puntos: string } | null
}
export interface PlantillaDisponibleApi {
  id: string
  nombre: string
  version: number
  totalPuntos: string
  categorias: Array<{ nombre: string; puntos: string }>
}
export interface VistaPlanApi {
  asignatura: { id: string; nombre: string; cursoId: string; curso: string; estadoCurso: string }
  plan: PlanApi | null
  elementosSinPonderar: SinPonderarApi[]
  plantillasDisponibles: PlantillaDisponibleApi[]
  permisos: { ponderar: boolean; cambiarPlantilla: boolean }
}

const objeto = (x: unknown): Record<string, unknown> => (x && typeof x === "object" ? (x as Record<string, unknown>) : {})
const num = (v: unknown, respaldo = 0) => (typeof v === "number" && Number.isFinite(v) ? v : respaldo)
/** Puntos del backend normalizados a «0.00»; un dato ilegible vale cero. */
export const puntosSeguros = (v: unknown): string => ((aCentesimas(v) ?? 0) / 100).toFixed(2)

export function aElemento(x: unknown): ElementoApi {
  const e = objeto(x)
  return {
    tipo: e.tipo === "evaluacion" ? "evaluacion" : "actividad",
    id: texto(e.id),
    titulo: texto(e.titulo, "Sin título"),
    estado: texto(e.estado),
    invalidada: e.invalidada === true,
    calificacionesPublicadas: e.calificacionesPublicadas === true,
  }
}
export function aPonderacion(x: unknown): PonderacionApi {
  const p = objeto(x)
  return {
    id: texto(p.id),
    categoriaPlanId: texto(p.categoriaPlanId),
    puntos: puntosSeguros(p.puntos),
    version: num(p.version, 1),
    liberada: p.liberada === true,
    creadoEn: typeof p.creadoEn === "string" ? p.creadoEn : null,
    actualizadoEn: typeof p.actualizadoEn === "string" ? p.actualizadoEn : null,
    elemento: aElemento(p.elemento),
  }
}
export function aCategoriaPlan(x: unknown, i = 0): CategoriaPlanApi {
  const c = objeto(x)
  return {
    id: texto(c.id, `categoria-${i}`),
    nombre: texto(c.nombre),
    puntos: puntosSeguros(c.puntos),
    orden: num(c.orden, i),
    usados: puntosSeguros(c.usados),
    disponibles: puntosSeguros(c.disponibles),
    liberados: puntosSeguros(c.liberados),
    liberadosPendientes: puntosSeguros(c.liberadosPendientes),
    ponderaciones: lista(c.ponderaciones).map(aPonderacion),
  }
}
export function aPlan(x: unknown): PlanApi | null {
  if (!x || typeof x !== "object") return null
  const p = objeto(x)
  const pl = objeto(p.plantilla)
  return {
    id: texto(p.id),
    plantilla: { id: texto(pl.id), nombre: texto(pl.nombre), versionActual: num(pl.versionActual, 1) },
    versionPlantilla: num(p.versionPlantilla, 1),
    totalPuntos: puntosSeguros(p.totalPuntos),
    usados: puntosSeguros(p.usados),
    disponibles: puntosSeguros(p.disponibles),
    liberados: puntosSeguros(p.liberados),
    completo: p.completo === true,
    categorias: lista(p.categorias).map(aCategoriaPlan).sort((a, b) => a.orden - b.orden),
  }
}
export function aVistaPlan(x: unknown): VistaPlanApi {
  const v = objeto(x)
  const a = objeto(v.asignatura)
  const pe = objeto(v.permisos)
  return {
    asignatura: { id: texto(a.id), nombre: texto(a.nombre), cursoId: texto(a.cursoId), curso: texto(a.curso), estadoCurso: texto(a.estadoCurso) },
    plan: aPlan(v.plan),
    elementosSinPonderar: lista(v.elementosSinPonderar).map((e) => {
      const o = objeto(e)
      const pr = o.propuesta && typeof o.propuesta === "object" ? objeto(o.propuesta) : null
      return { ...aElemento(e), propuesta: pr && texto(pr.categoriaPlanId) ? { categoriaPlanId: texto(pr.categoriaPlanId), categoria: texto(pr.categoria), puntos: puntosSeguros(pr.puntos) } : null }
    }),
    plantillasDisponibles: lista(v.plantillasDisponibles).map((p) => {
      const o = objeto(p)
      return {
        id: texto(o.id),
        nombre: texto(o.nombre),
        version: num(o.version, 1),
        totalPuntos: puntosSeguros(o.totalPuntos),
        categorias: lista(o.categorias).map((c) => ({ nombre: texto(objeto(c).nombre), puntos: puntosSeguros(objeto(c).puntos) })),
      }
    }),
    permisos: { ponderar: pe.ponderar === true, cambiarPlantilla: pe.cambiarPlantilla === true },
  }
}

// ------------------------------------------------------------------ cálculos y textos del plan
/** Porcentaje (0–100) de una parte sobre un total, para la barra. */
export function porcentaje(parte: string, total: string): number {
  const p = aCentesimas(parte) ?? 0
  const t = aCentesimas(total) ?? 0
  return t <= 0 ? 0 : Math.min(100, Math.round((p / t) * 100))
}
/** «X de Y puntos» con coma decimal. */
export const textoXdeY = (usados: string, total: string) => `${textoPuntosApi(usados)} de ${textoPuntosApi(total)} puntos`
export const hayLiberadosPendientes = (c: CategoriaPlanApi) => (aCentesimas(c.liberadosPendientes) ?? 0) > 0
export const planConLiberadosPendientes = (plan: PlanApi) => plan.categorias.some(hayLiberadosPendientes)
export const AVISO_LIBERADOS = "Puntos liberados sin reasignar; la redistribución automática está pendiente de definición institucional (§23)."
export const AVISO_SIN_PONDERAR = "Los elementos sin ponderar no cuentan para la calificación (D-267)."

/** Disponibles de la categoría para una edición: se suma lo que ya ocupa la propia ponderación. */
export function disponiblesParaEditar(c: CategoriaPlanApi, propia: PonderacionApi | null): string {
  const base = aCentesimas(c.disponibles) ?? 0
  const suma = propia && propia.categoriaPlanId === c.id && !propia.liberada ? (aCentesimas(propia.puntos) ?? 0) : 0
  return ((base + suma) / 100).toFixed(2)
}

export interface ResultadoPuntos {
  ok: boolean
  centesimas: number | null
  error: string | null
}
/** Valida los puntos que escribe la persona: coma o punto, 0,01 a 100, máximo 2 decimales. */
export function validarPuntos(texto: string): ResultadoPuntos {
  const c = leerPuntos(texto)
  if (c === null) return { ok: false, centesimas: null, error: "Escribe puntos con hasta 2 decimales, por ejemplo 12,5." }
  if (c < MIN_CENTESIMAS || c > MAX_CENTESIMAS) return { ok: false, centesimas: c, error: "Los puntos van de 0,01 a 100." }
  return { ok: true, centesimas: c, error: null }
}
export function validarMotivo(motivo: string, obligatorio: boolean): string | null {
  const m = motivo.trim()
  if (!m) return obligatorio ? "El motivo es obligatorio porque el elemento tiene calificaciones publicadas." : null
  if (m.length < MIN_MOTIVO) return `El motivo necesita al menos ${MIN_MOTIVO} caracteres.`
  if (m.length > MAX_MOTIVO) return `El motivo admite hasta ${MAX_MOTIVO} caracteres.`
  return null
}
/** D-272: con calificaciones publicadas, editar o retirar exige motivo. */
export const motivoObligatorio = (p: PonderacionApi) => p.elemento.calificacionesPublicadas

// ------------------------------------------------------------------ cuerpos enviados
export interface CuerpoPonderar {
  categoriaPlanId: string
  actividadId?: string
  evaluacionId?: string
  puntos: number
}
export function cuerpoPonderar(elemento: { tipo: TipoElemento; id: string }, categoriaPlanId: string, puntosTexto: string): CuerpoPonderar {
  return {
    categoriaPlanId,
    ...(elemento.tipo === "evaluacion" ? { evaluacionId: elemento.id } : { actividadId: elemento.id }),
    puntos: (leerPuntos(puntosTexto) ?? 0) / 100,
  }
}
export interface CuerpoEditarPonderacion {
  puntos: number
  categoriaPlanId?: string
  motivo?: string
}
export function cuerpoEditarPonderacion(d: { puntos: string; categoriaPlanId?: string; motivo?: string }): CuerpoEditarPonderacion {
  const motivo = d.motivo?.trim()
  return { puntos: (leerPuntos(d.puntos) ?? 0) / 100, ...(d.categoriaPlanId ? { categoriaPlanId: d.categoriaPlanId } : {}), ...(motivo ? { motivo } : {}) }
}

// ------------------------------------------------------------------ mensajes de error del plan
/** Los decimales con punto del backend («12.50») se muestran con coma la región configurada. */
export const conComaDecimal = (t: string) => t.replace(/(\d)\.(\d{1,2})(?!\d)/g, "$1,$2")

const MENSAJES_PLAN: Record<string, string> = {
  "sin-permiso": "Tu sesión no tiene permiso para esta operación.",
  "no-encontrada": "El elemento ya no existe. Actualiza la página.",
  "plantilla-inactiva": "La plantilla ya no está activa. Elige otra.",
  "plan-con-ponderaciones": "El plan ya tiene ponderaciones: no se puede cambiar de plantilla.",
  "plan-sin-cambios": "El plan ya usa esa plantilla.",
  "plan-ya-asignado": "La asignatura ya tiene un plan de calificación. Actualiza la página.",
  "plan-solo-lectura": "El curso está suspendido: el plan es de solo lectura.",
  "un-solo-elemento": "Elige una actividad o una evaluación, no ambas.",
  "elemento-ajeno": "El elemento no pertenece a esta asignatura.",
  "categoria-invalida": "La categoría no es válida. Actualiza la página.",
  "puntos-invalidos": "Escribe puntos de 0,01 a 100 con hasta 2 decimales.",
  "sin-plan": "La asignatura todavía no tiene plan de calificación. Asigna una plantilla primero.",
  "elemento-ya-ponderado": "El elemento ya está ponderado. Actualiza la página.",
  "elemento-invalidado": "El elemento está invalidado: ya no se puede ponderar ni cambiar.",
  "ponderacion-retirada": "La ponderación ya fue retirada. Actualiza la página.",
  "sin-cambios": "No hay cambios que guardar.",
  "motivo-obligatorio": "El motivo es obligatorio porque el elemento tiene calificaciones publicadas.",
  "motivo-invalido": `El motivo debe tener entre ${MIN_MOTIVO} y ${MAX_MOTIVO} caracteres.`,
  "asignatura-cerrada": "Las calificaciones de esta asignatura están cerradas: no se pueden cambiar calificaciones, ponderaciones ni plazos. La administración puede reabrirlas.",
  "no-disponible": "El servicio no responde en este momento. Inténtalo de nuevo.",
}

export function mensajeErrorPlan(codigo: string, mensajeBackend: string): string {
  return MENSAJES_PLAN[codigo] ?? conComaDecimal(mensajeBackend)
}

// ------------------------------------------------------------------ cálculo provisional (§12.3, §12.4, §12.9)
export type EstadoElementoEstudiante = "calificada" | "sin-calificar" | "sin-publicar"
export type MotivoSinNota = "plan-incompleto" | "pendientes"

export interface ElementoCalculoApi {
  ponderacionId: string
  tipo: "actividad" | "evaluacion"
  id: string
  titulo: string
  categoria: string
  puntos: string
  calificacionesPublicadas: boolean
}

export interface CeldaCalculoApi {
  ponderacionId: string
  estado: EstadoElementoEstudiante
  nota: string | null
  aporte: string | null
}

export interface EstudianteCalculoApi {
  matriculaId: string
  estadoMatricula: "vigente" | "finalizada"
  nombres: string
  apellidos: string
  correo: string
  /** Mismo orden que `VistaCalculoApi.elementos`. */
  elementos: CeldaCalculoApi[]
  sumaAportes: string | null
  notaProvisional: string | null
  motivoSinNota: MotivoSinNota | null
  aprobado: boolean | null
}

export interface MotivoCierreApi {
  codigo: string
  texto: string
  cantidad: number | null
  elementos: Array<{ tipo: "actividad" | "evaluacion"; id: string; titulo: string }>
}

export interface VistaCalculoApi {
  asignatura: { id: string; nombre: string; cursoId: string; curso: string; estadoCurso: string }
  provisional: boolean
  notaMinima: number
  planCompleto: boolean
  elementos: ElementoCalculoApi[]
  estudiantes: EstudianteCalculoApi[]
  precondiciones: { puedeCerrar: boolean; motivos: MotivoCierreApi[] }
  /** Cierre que congela la asignatura (§12.5); `null` si no hay. */
  cierreVigente: CierreVigenteApi | null
}

const registro = (x: unknown) => (x && typeof x === "object" ? x : {}) as Record<string, unknown>
const tipoElemento = (v: unknown): "actividad" | "evaluacion" => (v === "evaluacion" ? "evaluacion" : "actividad")
const decimalONulo = (v: unknown): string | null => (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : null)

/** «84.40» → «84,40»; «80.5» → «80,50». Siempre 2 decimales y coma la región configurada; sin valor, «—». */
export function textoNota(valor: string | null | undefined): string {
  const d = decimalONulo(valor)
  if (d === null) return "—"
  // Mitad hacia arriba exacta sobre los dígitos del texto: sin coma flotante en los empates de centésima.
  const [ent, dec = ""] = d.replace("-", "").split(".")
  const centesimas = BigInt(ent + dec.slice(0, 2).padEnd(2, "0")) + BigInt(Number(dec[2] ?? "0") >= 5 ? 1 : 0)
  const digitos = centesimas.toString().padStart(3, "0")
  return `${d.startsWith("-") ? "-" : ""}${digitos.slice(0, -2)},${digitos.slice(-2)}`
}

export function aMotivosCierre(x: unknown): MotivoCierreApi[] {
  return lista(x).map((m): MotivoCierreApi => {
    const o = registro(m)
    return {
      codigo: texto(o.codigo),
      texto: texto(o.texto),
      cantidad: typeof o.cantidad === "number" ? o.cantidad : null,
      elementos: lista(o.elementos).map((e) => {
        const k = registro(e)
        return { tipo: tipoElemento(k.tipo), id: texto(k.id), titulo: texto(k.titulo) }
      }),
    }
  })
}

export function aVistaCalculo(x: unknown): VistaCalculoApi {
  const d = registro(x)
  const a = registro(d.asignatura)
  const pre = registro(d.precondiciones)
  const elementos = lista(d.elementos).map((e, i): ElementoCalculoApi => {
    const o = registro(e)
    return {
      ponderacionId: texto(o.ponderacionId, `ponderacion-${i}`),
      tipo: tipoElemento(o.tipo),
      id: texto(o.id),
      titulo: texto(o.titulo),
      categoria: texto(o.categoria),
      puntos: decimalONulo(o.puntos) ?? "0.00",
      calificacionesPublicadas: o.calificacionesPublicadas === true,
    }
  })
  const estudiantes = lista(d.estudiantes).map((e, i): EstudianteCalculoApi => {
    const o = registro(e)
    const est = registro(o.estudiante)
    const celdas = lista(o.elementos).map((c, j): CeldaCalculoApi => {
      const k = registro(c)
      const estado: EstadoElementoEstudiante = k.estado === "calificada" || k.estado === "sin-publicar" ? k.estado : "sin-calificar"
      return { ponderacionId: texto(k.ponderacionId, elementos[j]?.ponderacionId ?? `ponderacion-${j}`), estado, nota: decimalONulo(k.nota), aporte: decimalONulo(k.aporte) }
    })
    return {
      matriculaId: texto(o.matriculaId, `matricula-${i}`),
      estadoMatricula: o.estadoMatricula === "finalizada" ? "finalizada" : "vigente",
      nombres: texto(est.nombres),
      apellidos: texto(est.apellidos),
      correo: texto(est.correo),
      elementos: celdas,
      sumaAportes: decimalONulo(o.sumaAportes),
      notaProvisional: decimalONulo(o.notaProvisional),
      motivoSinNota: o.motivoSinNota === "plan-incompleto" || o.motivoSinNota === "pendientes" ? o.motivoSinNota : null,
      aprobado: typeof o.aprobado === "boolean" ? o.aprobado : null,
    }
  })
  return {
    asignatura: { id: texto(a.id), nombre: texto(a.nombre), cursoId: texto(a.cursoId), curso: texto(a.curso), estadoCurso: texto(a.estadoCurso) },
    cierreVigente: aCierreVigente(d.cierreVigente),
    provisional: d.provisional !== false,
    notaMinima: typeof d.notaMinima === "number" && Number.isFinite(d.notaMinima) ? d.notaMinima : 70,
    planCompleto: d.planCompleto === true,
    elementos,
    estudiantes,
    precondiciones: {
      puedeCerrar: pre.puedeCerrar === true,
      motivos: aMotivosCierre(pre.motivos),
    },
  }
}

export const TEXTO_MOTIVO_SIN_NOTA: Record<MotivoSinNota, string> = {
  "plan-incompleto": "Sin nota: el plan de calificación aún no está completo (los puntos ponderados no suman 100).",
  pendientes: "Sin nota: faltan calificaciones de elementos ponderados por registrar o publicar.",
}

export const TEXTO_ESTADO_CELDA: Record<EstadoElementoEstudiante, string> = {
  calificada: "Calificada",
  "sin-calificar": "Sin calificar",
  "sin-publicar": "Sin publicar",
}

const ETIQUETA_ESTADO_ELEMENTO: Record<string, string> = { borrador: "Borrador", publicada: "Publicada" }
/** Estado del elemento ponderado (actividad o evaluación) en español; un estado desconocido se muestra tal cual. */
export const etiquetaEstadoElemento = (estado: string) => ETIQUETA_ESTADO_ELEMENTO[estado] ?? estado

export const AVISO_PROVISIONAL = "Provisional: aún no hay cierre"

/** Aviso sobre la tabla según el cierre vigente (I1): con cierre la tabla es el cálculo actual, no la nota cerrada. */
export function textoAvisoCalculo(c: CierreVigenteApi | null): string {
  if (!asignaturaCongelada(c)) return AVISO_PROVISIONAL
  return `Versión ${c?.numero} ${c?.estado === "publicado" ? "publicada" : "cerrada"}; la tabla muestra el cálculo actual`
}
/** Las condiciones para cerrar solo importan mientras no hay un cierre que congele la asignatura. */
export const mostrarCondicionesCierre = (c: CierreVigenteApi | null) => !asignaturaCongelada(c)

/** Ruta del elemento según el rol: tutor por asignatura, administrador por curso. */
export function enlaceElemento(modo: "tutor" | "admin", asignatura: { id: string; cursoId: string }, e: { tipo: "actividad" | "evaluacion"; id: string }): string {
  const seg = e.tipo === "actividad" ? "actividades" : "evaluaciones"
  return modo === "tutor"
    ? `/tutor/${seg}/${encodeURIComponent(asignatura.id)}/${encodeURIComponent(e.id)}`
    : `/cursos/${encodeURIComponent(asignatura.cursoId)}/${seg}/${encodeURIComponent(e.id)}`
}

// =================================================================== Cierre de calificaciones (§12.5, §12.7, D-166)
export type EstadoCierre = "cerrado" | "reabierto" | "publicado"
export const ETIQUETA_ESTADO_CIERRE: Record<EstadoCierre, string> = { cerrado: "Cerrada", reabierto: "Reabierta", publicado: "Publicada" }

export interface PersonaCierreApi {
  id: string
  nombres: string
  apellidos: string
}
export interface CierreVigenteApi {
  id: string
  numero: number
  estado: EstadoCierre
  cerradoEn: string | null
  cerradoPor: PersonaCierreApi | null
  permisos: { reabrir: boolean }
}
export interface ResultadoCierreApi {
  matriculaId: string
  nombres: string
  apellidos: string
  correo: string
  notaFinal: string | null
  aprobado: boolean | null
}
export interface CierreApi {
  id: string
  asignaturaId: string
  numero: number
  estado: EstadoCierre
  vigente: boolean
  cerradoEn: string | null
  cerradoPor: PersonaCierreApi | null
  reabiertoEn: string | null
  reabiertoPor: PersonaCierreApi | null
  motivoReapertura: string | null
  publicadoEn: string | null
  publicadoPor: PersonaCierreApi | null
  notaMinima: string
  resultados: ResultadoCierreApi[]
  permisos: { reabrir: boolean }
}
export interface HistorialCierresApi {
  asignatura: { id: string; nombre: string; cursoId: string; curso: string }
  /** De la versión más reciente a la primera. */
  cierres: CierreApi[]
}

const estadoCierre = (v: unknown): EstadoCierre => (v === "reabierto" || v === "publicado" ? v : "cerrado")
const fechaOnula = (v: unknown): string | null => (typeof v === "string" && v ? v : null)
function aPersona(x: unknown): PersonaCierreApi | null {
  if (!x || typeof x !== "object") return null
  const o = registro(x)
  return { id: texto(o.id), nombres: texto(o.nombres), apellidos: texto(o.apellidos) }
}
export const nombrePersona = (p: PersonaCierreApi | null) => (p ? `${p.nombres} ${p.apellidos}`.trim() || "—" : "—")

export function aCierreVigente(x: unknown): CierreVigenteApi | null {
  if (!x || typeof x !== "object") return null
  const o = registro(x)
  if (!texto(o.id)) return null
  return {
    id: texto(o.id),
    numero: num(o.numero, 1),
    estado: estadoCierre(o.estado),
    cerradoEn: fechaOnula(o.cerradoEn),
    cerradoPor: aPersona(o.cerradoPor),
    permisos: { reabrir: registro(o.permisos).reabrir === true },
  }
}
/** Con un cierre cerrado o publicado las calificaciones, ponderaciones y plazos están congelados (D-166). */
export const asignaturaCongelada = (c: CierreVigenteApi | null) => c !== null && c.estado !== "reabierto"

/**
 * Congelación de la asignatura (I5): el cierre vigente del cálculo o, si falta, el del historial.
 * `desconocida` cuando no se pudo cargar ni uno ni otro: no se habilitan acciones a ciegas.
 */
export function congelacionAsignatura(cierre: CierreVigenteApi | null, historial: HistorialCierresApi | null, calculoCargado: boolean): { estado: "congelada" | "libre" | "desconocida"; cierre: EstadoCierre | null } {
  if (asignaturaCongelada(cierre)) return { estado: "congelada", cierre: cierre?.estado ?? null }
  const vigente = historial?.cierres.find((c) => c.vigente && c.estado !== "reabierto")
  if (vigente) return { estado: "congelada", cierre: vigente.estado }
  if (!calculoCargado && !historial) return { estado: "desconocida", cierre: null }
  return { estado: "libre", cierre: null }
}

export function aCierre(x: unknown): CierreApi {
  const o = registro(x)
  const resultados = lista(o.resultados).map((r, i): ResultadoCierreApi => {
    const k = registro(r)
    const e = registro(k.estudiante)
    return {
      matriculaId: texto(k.matriculaId, `matricula-${i}`),
      nombres: texto(e.nombres),
      apellidos: texto(e.apellidos),
      correo: texto(e.correo),
      notaFinal: decimalONulo(k.notaFinal),
      aprobado: typeof k.aprobado === "boolean" ? k.aprobado : null,
    }
  })
  return {
    id: texto(o.id),
    asignaturaId: texto(o.asignaturaId),
    numero: num(o.numero, 1),
    estado: estadoCierre(o.estado),
    vigente: o.vigente === true,
    cerradoEn: fechaOnula(o.cerradoEn),
    cerradoPor: aPersona(o.cerradoPor),
    reabiertoEn: fechaOnula(o.reabiertoEn),
    reabiertoPor: aPersona(o.reabiertoPor),
    motivoReapertura: fechaOnula(o.motivoReapertura),
    publicadoEn: fechaOnula(o.publicadoEn),
    publicadoPor: aPersona(o.publicadoPor),
    notaMinima: decimalONulo(o.notaMinima) ?? "70.00",
    resultados,
    permisos: { reabrir: registro(o.permisos).reabrir === true },
  }
}

/** Ordena de la versión más reciente a la primera, sin fiarse del orden del servidor. */
export function ordenarCierres(cierres: CierreApi[]): CierreApi[] {
  return [...cierres].sort((a, b) => b.numero - a.numero)
}
export function aHistorialCierres(x: unknown): HistorialCierresApi {
  const d = registro(x)
  const a = registro(d.asignatura)
  return {
    asignatura: { id: texto(a.id), nombre: texto(a.nombre), cursoId: texto(a.cursoId), curso: texto(a.curso) },
    cierres: ordenarCierres(lista(d.cierres).map(aCierre)),
  }
}

export type ResultadoLoteAsignatura =
  | { asignaturaId: string; asignatura: string; estado: "cerrado"; numero: number | null }
  | { asignaturaId: string; asignatura: string; estado: "no-cerrado"; codigo: string; mensaje: string; motivos: MotivoCierreApi[] }
export interface LoteCierresApi {
  cursoId: string
  curso: string
  cerradas: number
  noCerradas: number
  resultados: ResultadoLoteAsignatura[]
}
export function aLoteCierres(x: unknown): LoteCierresApi {
  const d = registro(x)
  const resultados = lista(d.resultados).map((r): ResultadoLoteAsignatura => {
    const o = registro(r)
    if (o.estado === "cerrado") {
      return { asignaturaId: texto(o.asignaturaId), asignatura: texto(o.asignatura), estado: "cerrado", numero: typeof registro(o.cierre).numero === "number" ? (registro(o.cierre).numero as number) : null }
    }
    return {
      asignaturaId: texto(o.asignaturaId),
      asignatura: texto(o.asignatura),
      estado: "no-cerrado",
      codigo: texto(o.error),
      mensaje: mensajeErrorCierre(texto(o.error), texto(o.mensaje)),
      motivos: aMotivosCierre(o.motivos),
    }
  })
  return {
    cursoId: texto(d.cursoId),
    curso: texto(d.curso),
    cerradas: typeof d.cerradas === "number" ? d.cerradas : resultados.filter((r) => r.estado === "cerrado").length,
    noCerradas: typeof d.noCerradas === "number" ? d.noCerradas : resultados.filter((r) => r.estado === "no-cerrado").length,
    resultados,
  }
}

/** Motivo de la reapertura: obligatorio, 3 a 2000 caracteres. */
export function validarMotivoReapertura(motivo: string): string | null {
  const m = typeof motivo === "string" ? motivo.trim() : ""
  if (!m) return "Escribe el motivo de la reapertura."
  if (m.length < MIN_MOTIVO) return `El motivo necesita al menos ${MIN_MOTIVO} caracteres.`
  if (m.length > MAX_MOTIVO) return `El motivo admite hasta ${MAX_MOTIVO} caracteres.`
  return null
}
export const cuerpoReapertura = (motivo: string): { motivo: string } => ({ motivo: motivo.trim() })

export const MENSAJE_ASIGNATURA_CERRADA = "Las calificaciones de esta asignatura están cerradas: no se pueden cambiar calificaciones, ponderaciones ni plazos. La administración puede reabrirlas."
export const AVISO_CIERRE_SOLO_LECTURA = "Calificaciones cerradas por la administración: no se pueden cambiar calificaciones, ponderaciones ni plazos de esta asignatura."
export const AVISO_PUBLICADO_SOLO_LECTURA = "Calificaciones publicadas por la administración: no se pueden cambiar calificaciones, ponderaciones ni plazos de esta asignatura."
/** Texto según el estado del cierre vigente (cerrado o publicado) para el aviso de solo lectura. */
export const avisoSoloLecturaCierre = (c: { estado: EstadoCierre } | null) => (c?.estado === "publicado" ? AVISO_PUBLICADO_SOLO_LECTURA : AVISO_CIERRE_SOLO_LECTURA)

const MENSAJES_CIERRE: Record<string, string> = {
  "sin-permiso": "Tu sesión no tiene permiso para cerrar ni reabrir calificaciones.",
  "no-encontrada": "La asignatura, el curso o el cierre ya no existe. Actualiza la página.",
  "no-se-puede-cerrar": "La asignatura todavía no se puede cerrar: hay condiciones pendientes.",
  "ya-cerrada": "La asignatura ya está cerrada. Actualiza la página.",
  "asignatura-cerrada": MENSAJE_ASIGNATURA_CERRADA,
  "cierre-publicado": "El cierre ya está publicado: no se puede reabrir.",
  "ya-publicado": "Las calificaciones de esta asignatura ya están publicadas. Actualiza la página.",
  "cierre-no-vigente": "Este cierre ya no está vigente (se reabrió antes). Actualiza la página.",
  "motivo-obligatorio": "El motivo de la reapertura es obligatorio.",
  "motivo-invalido": `El motivo debe tener entre ${MIN_MOTIVO} y ${MAX_MOTIVO} caracteres.`,
  "no-disponible": "El servicio no responde en este momento. Inténtalo de nuevo.",
}
export function mensajeErrorCierre(codigo: string, mensajeBackend: string): string {
  return MENSAJES_CIERRE[codigo] ?? conComaDecimal(mensajeBackend)
}

/** Fecha DD/MM/AAAA de un instante ISO, zona la zona horaria configurada. */
const formatoFechaEc = new Intl.DateTimeFormat(LOCALE, { timeZone: ZONA_HORARIA, day: "2-digit", month: "2-digit", year: "numeric" })
export function fechaCierre(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "—" : formatoFechaEc.format(d)
}

/** Fecha y hora «DD/MM/AAAA HH:mm», zona la zona horaria configurada. */
const formatoFechaHoraEc = new Intl.DateTimeFormat(LOCALE, { timeZone: ZONA_HORARIA, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
export function fechaHoraCierre(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  const p = Object.fromEntries(formatoFechaHoraEc.formatToParts(d).map((x) => [x.type, x.value]))
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}


// =================================================================== Publicación y vista del estudiante (§12.6, §12.7, §8.3)
export const MENSAJE_PUBLICACION_IRREVERSIBLE = "No se puede deshacer; los estudiantes verán su nota final."

/** Con el cierre en estado «cerrado» el administrador puede publicar; publicada, ya no se reabre. */
export const puedePublicar = (c: CierreVigenteApi | null) => c !== null && c.estado === "cerrado"

export type ResultadoPublicacionAsignatura =
  | { asignaturaId: string; asignatura: string; estado: "publicado"; numero: number | null }
  | { asignaturaId: string; asignatura: string; estado: "no-publicado"; codigo: string; mensaje: string }
export interface LotePublicacionesApi {
  cursoId: string
  curso: string
  publicadas: number
  noPublicadas: number
  resultados: ResultadoPublicacionAsignatura[]
}
export function aLotePublicaciones(x: unknown): LotePublicacionesApi {
  const d = registro(x)
  const resultados = lista(d.resultados).map((r): ResultadoPublicacionAsignatura => {
    const o = registro(r)
    if (o.estado === "publicado") {
      const n = registro(o.cierre).numero
      return { asignaturaId: texto(o.asignaturaId), asignatura: texto(o.asignatura), estado: "publicado", numero: typeof n === "number" ? n : null }
    }
    return { asignaturaId: texto(o.asignaturaId), asignatura: texto(o.asignatura), estado: "no-publicado", codigo: texto(o.error), mensaje: mensajeErrorCierre(texto(o.error), texto(o.mensaje)) }
  })
  return {
    cursoId: texto(d.cursoId),
    curso: texto(d.curso),
    publicadas: typeof d.publicadas === "number" ? d.publicadas : resultados.filter((r) => r.estado === "publicado").length,
    noPublicadas: typeof d.noPublicadas === "number" ? d.noPublicadas : resultados.filter((r) => r.estado === "no-publicado").length,
    resultados,
  }
}

export interface DetalleNotaEstudianteApi {
  titulo: string
  tipo: string
  categoria: string
  puntos: string | null
  nota: string | null
  aporte: string | null
}
export interface AsignaturaPublicadaApi {
  asignaturaId: string
  asignatura: string
  numero: number
  publicadoEn: string | null
  notaFinal: string | null
  aprobado: boolean | null
  notaMinima: string
  detalle: DetalleNotaEstudianteApi[]
}
export interface AsignaturaPendienteApi {
  asignaturaId: string
  asignatura: string
  estado: string
}
export interface CursoCalificacionesApi {
  id: string
  nombre: string
  estado: EstadoCursoApi
  estadoEtiqueta: string
  matriculaId: string
  soloLectura: boolean
  /** Promedio final con dos decimales (D-387); `null` hasta que se publiquen todas las asignaturas (D-418). */
  promedioCurso: string | null
  /** Resultado del curso: aprobado solo si todas las asignaturas aprueban; `null` sin promedio. */
  aprobadoCurso: boolean | null
  /** Asignaturas con calificaciones publicadas (n) y total del curso (m). */
  asignaturasPublicadas: number
  asignaturasTotal: number
  /** Reporte final en PDF (D-388): disponible con todos los cierres publicados. */
  reporteFinalDisponible: boolean
  asignaturas: AsignaturaPublicadaApi[]
  pendientes: AsignaturaPendienteApi[]
}
export interface MisCalificacionesApi {
  cursos: CursoCalificacionesApi[]
}
const ESTADOS_CURSO: EstadoCursoApi[] = ["en_preparacion", "en_curso", "finalizado", "suspendido", "cancelado"]
/** D-418: sin todos los cierres publicados no hay promedio. */
export const textoPromedioPendiente = (publicadas: number, total: number) => total === 0 ? "Disponible cuando el curso tenga asignaturas con resultados publicados" : `Disponible cuando se publiquen todas las asignaturas (${publicadas} de ${total})`
/** D-418: en pantalla y PDF se dice «Aprobado / No aprobado». */
export const textoResultadoCurso = (aprobado: boolean) => (aprobado ? "Aprobado" : "No aprobado")
/** Descarga del reporte final (D-420); la ruta del servidor reenvía la sesión al backend. */
export const urlReporteFinal = (matriculaId: string) => `/descargas/mi-curso/${encodeURIComponent(matriculaId)}/reporte-final`

export function aMisCalificaciones(x: unknown): MisCalificacionesApi {
  const d = registro(x)
  return {
    cursos: lista(d.cursos).map((c, i): CursoCalificacionesApi => {
      const o = registro(c)
      const asignaturas = lista(o.asignaturas)
      const pendientes = lista(o.pendientes)
      const promedioCurso = decimalONulo(o.promedioCurso)
      const publicadas = num(o.asignaturasPublicadas, asignaturas.length)
      return {
        id: texto(o.id, `curso-${i}`),
        nombre: texto(o.nombre, "Curso"),
        estado: ESTADOS_CURSO.includes(o.estado as EstadoCursoApi) ? (o.estado as EstadoCursoApi) : "en_curso",
        estadoEtiqueta: texto(o.estadoEtiqueta, texto(o.estado)),
        matriculaId: texto(o.matriculaId),
        soloLectura: o.soloLectura === true,
        promedioCurso,
        aprobadoCurso: promedioCurso !== null && typeof o.aprobadoCurso === "boolean" ? o.aprobadoCurso : null,
        asignaturasPublicadas: publicadas,
        asignaturasTotal: num(o.asignaturasTotal, publicadas + pendientes.length),
        reporteFinalDisponible: o.reporteFinalDisponible === true && promedioCurso !== null && typeof o.aprobadoCurso === "boolean",
        asignaturas: asignaturas.map((a, j): AsignaturaPublicadaApi => {
          const k = registro(a)
          const cierre = registro(k.cierre)
          return {
            asignaturaId: texto(k.asignaturaId, `asignatura-${j}`),
            asignatura: texto(k.asignatura, "Asignatura"),
            numero: num(cierre.numero, 1),
            publicadoEn: fechaOnula(cierre.publicadoEn),
            notaFinal: decimalONulo(k.notaFinal),
            aprobado: typeof k.aprobado === "boolean" ? k.aprobado : null,
            notaMinima: decimalONulo(k.notaMinima) ?? "70.00",
            detalle: lista(k.detalle).map((e): DetalleNotaEstudianteApi => {
              const m = registro(e)
              return { titulo: texto(m.titulo, "Elemento"), tipo: texto(m.tipo), categoria: texto(m.categoria), puntos: decimalONulo(m.puntos), nota: decimalONulo(m.nota), aporte: decimalONulo(m.aporte) }
            }),
          }
        }),
        pendientes: pendientes.map((p, j): AsignaturaPendienteApi => {
          const k = registro(p)
          return { asignaturaId: texto(k.asignaturaId, `pendiente-${j}`), asignatura: texto(k.asignatura, "Asignatura"), estado: texto(k.estado, "Pendiente de publicación") }
        }),
      }
    }),
  }
}

/** Etiqueta del tipo de elemento en el detalle («actividad» → «Actividad»). */
export const etiquetaTipoDetalle = (t: string) => (t === "evaluacion" || t === "evaluación" ? "Evaluación" : t === "actividad" ? "Actividad" : t ? t.charAt(0).toUpperCase() + t.slice(1) : "—")

/** Códigos que no son un fallo sino «ya estaba hecho» en un lote (I4): se muestran con tono neutro. */
export const YA_HECHO_CIERRE = ["ya-cerrada", "asignatura-cerrada"]
export const YA_HECHO_PUBLICACION = ["ya-publicado"]
