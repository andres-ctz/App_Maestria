/** Tipos y etiquetas de convocatorias (§5), sin dependencias de servidor: sirven en componentes de cliente. */
import type { DocumentoPublico } from "@/lib/convocatorias/documentos"
import type { EstadoCatalogo, Modalidad } from "@/lib/institucional/tipos"

export type EstadoConvocatoriaApi =
  | "borrador"
  | "programada"
  | "abierta"
  | "preparacion"
  | "en_curso"
  | "cerrada"
  | "suspendida"
  | "cancelada"

export type Transicion = "programar" | "iniciar" | "cerrar" | "suspender" | "reanudar" | "cancelar"

export const etiquetaEstadoConvocatoria: Record<EstadoConvocatoriaApi, string> = {
  borrador: "Borrador",
  programada: "Programada",
  abierta: "Abierta",
  preparacion: "Preparación",
  en_curso: "En curso",
  cerrada: "Cerrada",
  suspendida: "Suspendida",
  cancelada: "Cancelada",
}

export const tonoEstadoConvocatoria = {
  borrador: "neutral",
  programada: "info",
  abierta: "success",
  preparacion: "warning",
  en_curso: "info",
  cerrada: "neutral",
  suspendida: "warning",
  cancelada: "danger",
} as const satisfies Record<EstadoConvocatoriaApi, "success" | "warning" | "danger" | "neutral" | "info">

export interface TipoDocumento {
  id: string
  codigo: string
  nombre: string
  descripcion: string | null
  estado: EstadoCatalogo
  usos: number
}

export interface Requisito {
  id: string
  tipoDocumento: { id: string; codigo: string; nombre: string; estado: EstadoCatalogo }
  obligatorio: boolean
  variosArchivos: boolean
  indicaciones: string | null
  orden: number
}

export interface ConvocatoriaApi {
  id: string
  nombre: string
  descripcion: string | null
  informacionPublica: string | null
  programa: { id: string; codigo: string; nombre: string; modalidad: Modalidad; estado: EstadoCatalogo; facultad: { id: string; nombre: string } }
  periodo: { id: string; codigo: string; nombre: string; estado: EstadoCatalogo; fechaInicio: string; fechaFin: string }
  aperturaPostulaciones: string | null
  cierrePostulaciones: string | null
  fechaInicio: string | null
  fechaFin: string | null
  diasRevision: number
  cupos: number
  estado: EstadoConvocatoriaApi
  estadoAnterior: EstadoConvocatoriaApi | null
  motivoEstado: string | null
  cerradaEn: string | null
  origen: { id: string; nombre: string } | null
  requisitos: Requisito[]
}

export interface DatosConvocatoria {
  nombre: string
  descripcion: string | null
  informacionPublica: string | null
  programaId: string
  periodoId: string
  aperturaPostulaciones: string | null
  cierrePostulaciones: string | null
  fechaInicio: string | null
  fechaFin: string | null
  cupos: number
  diasRevision: number
}

export interface DatosRequisito {
  tipoDocumentoId?: string
  obligatorio: boolean
  variosArchivos: boolean
  indicaciones: string | null
}

export interface DatosTipoDocumento {
  codigo: string
  nombre: string
  descripcion: string | null
}

/** Estado tal como se ve en el catálogo público (D-025). */
export type EstadoPublico = "proximamente" | "abierta" | "preparacion" | "en_curso" | "cerrada"

export const etiquetaEstadoPublico: Record<EstadoPublico, string> = {
  proximamente: "Próximamente",
  abierta: "Postulaciones abiertas",
  preparacion: "En preparación",
  en_curso: "En curso",
  cerrada: "Cerrada",
}

export interface ConvocatoriaPublica {
  id: string
  nombre: string
  descripcion: string | null
  informacionPublica: string | null
  programa: { codigo: string; nombre: string; modalidad: Modalidad; facultad: { id: string; nombre: string } }
  periodo: { codigo: string; nombre: string }
  aperturaPostulaciones: string
  cierrePostulaciones: string
  fechaInicio: string
  fechaFin: string
  cupos: number
  estado: EstadoPublico
  admitePostulaciones: boolean
  requisitos: { nombre: string; descripcion: string | null; obligatorio: boolean; variosArchivos: boolean; indicaciones: string | null }[]
  /** Documentos públicos y vigentes (§5.3, D-314), en la misma respuesta de la lista. */
  documentos: DocumentoPublico[]
}

/** Qué se puede cambiar en cada estado; refleja las reglas del backend, que es quien las aplica. */
export function bloqueos(estado: EstadoConvocatoriaApi) {
  const historica = estado === "cerrada" || estado === "cancelada"
  return {
    editable: !historica,
    programaPeriodo: estado !== "borrador",
    apertura: !["borrador", "programada"].includes(estado),
    cierre: !["borrador", "programada", "abierta"].includes(estado),
    inicio: ["en_curso", "suspendida"].includes(estado) || historica,
    requisitos: !["borrador", "programada"].includes(estado),
  }
}
