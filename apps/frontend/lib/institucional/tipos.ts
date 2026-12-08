/** Tipos y etiquetas de §4, sin dependencias de servidor: se pueden usar en componentes de cliente. */

export type EstadoCatalogo = "activo" | "inactivo"
export type Modalidad = "presencial" | "virtual" | "hibrida"
export type UnidadDuracion = "meses" | "periodos"
export type EstadoAsignacion = "activa" | "suspendida" | "finalizada"

export const etiquetaModalidad: Record<Modalidad, string> = { presencial: "Presencial", virtual: "Virtual", hibrida: "Híbrida" }
export const etiquetaUnidad: Record<UnidadDuracion, [string, string]> = { meses: ["mes", "meses"], periodos: ["período", "períodos"] }

export interface Facultad {
  id: string
  codigo: string
  nombre: string
  descripcion: string | null
  estado: EstadoCatalogo
  programasActivos: number
  programasTotales: number
}

export interface Asignacion {
  id: string
  coordinador: { id: string; nombres: string; apellidos: string; correo: string }
  estado: EstadoAsignacion
  fechaInicio: string
  fechaFin: string | null
  motivo: string | null
}

export interface Programa {
  id: string
  codigo: string
  nombre: string
  facultad: { id: string; codigo: string; nombre: string; estado: EstadoCatalogo }
  modalidad: Modalidad
  descripcion: string | null
  informacionAcademica: string | null
  duracion: { valor: number; unidad: UnidadDuracion } | null
  estado: EstadoCatalogo
  periodos: { id: string; codigo: string; nombre: string; estado: EstadoCatalogo; fechaInicio: string; fechaFin: string }[]
  asignaciones: Asignacion[]
}

export interface Periodo {
  id: string
  codigo: string
  nombre: string
  fechaInicio: string
  fechaFin: string
  estado: EstadoCatalogo
  programas: { id: string; codigo: string; nombre: string }[]
}

export interface DatosFacultad {
  codigo: string
  nombre: string
  descripcion: string | null
}
export interface DatosPrograma {
  codigo: string
  nombre: string
  facultadId: string
  modalidad: Modalidad
  descripcion: string | null
  informacionAcademica: string | null
  duracionValor: number | null
  duracionUnidad: UnidadDuracion | null
}
export interface DatosPeriodo {
  codigo: string
  nombre: string
  fechaInicio: string
  fechaFin: string
}

export type CambioAsignacion = "suspender" | "reactivar" | "finalizar"
export type Recurso = "facultades" | "programas" | "periodos"
