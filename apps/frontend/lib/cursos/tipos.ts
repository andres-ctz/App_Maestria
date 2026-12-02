/** Tipos, etiquetas y utilidades de cursos, módulos y asignaturas (§9) para componentes de cliente. Sin dependencias de servidor. */
export { fechaDiaLegible } from "@/lib/admisiones/tipos"

export type EstadoCursoApi = "en_preparacion" | "en_curso" | "finalizado" | "suspendido" | "cancelado"

/** Cuánto se puede editar la estructura (D-080): libre, parcial (En curso) o solo lectura. */
export type EdicionEstructuraApi = "libre" | "parcial" | "lectura"

export const etiquetaEstadoCurso: Record<EstadoCursoApi, string> = {
  en_preparacion: "En preparación",
  en_curso: "En curso",
  finalizado: "Finalizado",
  suspendido: "Suspendido",
  cancelado: "Cancelado",
}

export const tonoEstadoCurso = {
  en_preparacion: "warning",
  en_curso: "info",
  finalizado: "neutral",
  suspendido: "warning",
  cancelado: "danger",
} as const satisfies Record<EstadoCursoApi, "success" | "warning" | "danger" | "neutral" | "info">

export interface AsignaturaApi {
  id: string
  moduloId: string | null
  nombre: string
  descripcion: string | null
  orden: number
}

export interface ModuloApi {
  id: string
  nombre: string
  descripcion: string | null
  orden: number
  asignaturas: AsignaturaApi[]
}

interface CursoBaseApi {
  id: string
  nombre: string
  descripcion: string | null
  convocatoria: { id: string; nombre: string; estado: string }
  programa: { id: string; codigo: string; nombre: string }
  periodo: { id: string; codigo: string; nombre: string }
  /** AAAA-MM-DD. */
  fechaInicio: string | null
  fechaFin: string | null
  estado: EstadoCursoApi
  estadoEtiqueta: string
}

export interface CursoResumenApi extends CursoBaseApi {
  totalModulos: number
  totalAsignaturas: number
}

export interface CursoVistaApi extends CursoBaseApi {
  origenId: string | null
  edicion: EdicionEstructuraApi
  modulos: ModuloApi[]
  asignaturasDirectas: AsignaturaApi[]
}

/** Lo que ve el estudiante con matrícula vigente (D-082). */
export interface MiCursoApi extends CursoBaseApi {
  matriculaId: string
  modulos: ModuloApi[]
  asignaturasDirectas: AsignaturaApi[]
}

export interface DatosEstructura {
  nombre: string
  descripcion?: string | null
  orden?: number
}

export interface DatosAsignatura extends DatosEstructura {
  /** `null` la deja como directa del curso; si falta, al editar no cambia. */
  moduloId?: string | null
}

/** Valor del selector para «sin módulo» (los valores de un Select no pueden ser null). */
export const SIN_MODULO = "__directa__"

/** Mensajes en español para los códigos de error de cursos (409, 400 y 404). */
const MENSAJES_ERROR: Record<string, string> = {
  "estructura-solo-lectura": "Con el curso en este estado la estructura es de solo lectura. Actualiza la página.",
  "estructura-bloqueada": "Con el curso en marcha no se pueden quitar ni mover módulos y asignaturas. Puedes crear y editar nombre, descripción y orden.",
  "modulo-con-asignaturas": "El módulo todavía tiene asignaturas: muévelas o quítalas antes de quitar el módulo.",
  "nombre-duplicado": "Ya existe un elemento con ese nombre en este curso. Usa otro nombre.",
  "modulo-invalido": "El módulo elegido ya no existe en este curso. Actualiza la página.",
  "no-encontrado": "El elemento ya no existe. Actualiza la página.",
}

/** Mensaje para el usuario: el propio del código si lo conocemos y, si no, el que envía el backend. */
export function mensajeErrorCurso(codigo: string, mensajeBackend: string): string {
  return MENSAJES_ERROR[codigo] ?? mensajeBackend
}

/** Qué operaciones permite cada nivel de edición (D-080). */
export function permisosEstructura(edicion: EdicionEstructuraApi) {
  return { crear: edicion !== "lectura", editar: edicion !== "lectura", quitarOMover: edicion === "libre" }
}

export function rangoFechasCurso(inicio: string | null, fin: string | null): string {
  const f = (d: string) => d.split("-").reverse().join("/")
  return inicio && fin ? `${f(inicio)} – ${f(fin)}` : "Sin definir"
}
