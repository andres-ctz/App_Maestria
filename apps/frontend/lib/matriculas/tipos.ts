/** Tipos, etiquetas y utilidades de matrículas (§8) para componentes de cliente. Sin dependencias de servidor. */
import type { PersonaApi } from "@/lib/admisiones/tipos"
import type { EstadoConvocatoriaApi } from "@/lib/convocatorias/tipos"

export { fechaCortaLegible, fechaHoraLegible, nombreCompleto, type PersonaApi } from "@/lib/admisiones/tipos"

export type EstadoMatriculaApi = "vigente" | "finalizada" | "retirada"

export const etiquetaEstadoMatricula: Record<EstadoMatriculaApi, string> = {
  vigente: "Vigente",
  finalizada: "Finalizada",
  retirada: "Retirada",
}

export const tonoEstadoMatricula = {
  vigente: "success",
  finalizada: "neutral",
  retirada: "danger",
} as const satisfies Record<EstadoMatriculaApi, "success" | "warning" | "danger" | "neutral" | "info">

export interface MatriculaApi {
  id: string
  /** En grupos de cuatro, como aparece en el comprobante. */
  codigo: string
  estado: EstadoMatriculaApi
  postulacionId: string
  matriculadaEn: string
  retiradaEn: string | null
  motivoRetiro: string | null
  finalizadaEn: string | null
  convocatoria: { id: string; nombre: string; estado: EstadoConvocatoriaApi }
  programa: { id: string; codigo: string; nombre: string }
  estudiante: PersonaApi
  responsable: string
  retiradaPor: string | null
}

export interface HistorialMatriculaApi {
  id: string
  estadoAnterior: EstadoMatriculaApi | null
  estadoNuevo: EstadoMatriculaApi
  motivo: string | null
  creadoEn: string
  /** Nulo en los cambios automáticos (cierre de la convocatoria). */
  actor: string | null
}

export interface MiMatriculaApi {
  id: string
  codigo: string
  estado: EstadoMatriculaApi
  matriculadaEn: string
  retiradaEn: string | null
  finalizadaEn: string | null
  convocatoria: { id: string; nombre: string }
  programa: { codigo: string; nombre: string }
}

export interface CandidatasApi {
  convocatoria: { id: string; nombre: string; estado: EstadoConvocatoriaApi; programa: { id: string; codigo: string; nombre: string } }
  /** Si con la convocatoria en su estado actual se pueden registrar matrículas (D-072). */
  admiteRegistro: boolean
  candidatas: { postulacionId: string; asignadaEn: string; postulante: PersonaApi }[]
}

/** Lo único que devuelve la verificación pública (D-066, D-074). */
export interface VerificacionApi {
  valido: true
  estado: EstadoMatriculaApi
  programa: string
  convocatoria: string
  /** DD/MM/AAAA, hora de Ecuador. */
  fechaMatricula: string
}

export const MOTIVO_MINIMO = 3

/** Mensajes en español para los códigos de error de matrículas (409 y 400). */
const MENSAJES_ERROR: Record<string, string> = {
  "no-admitida": "Solo se matricula a quien está admitido: la postulación cambió de estado. Actualiza la lista.",
  "sin-cupo-vigente": "La postulación ya no tiene un cupo vigente asignado, por eso no se puede matricular.",
  "convocatoria-no-admite": "Solo se registran matrículas con la convocatoria en Preparación o En curso.",
  "ya-matriculada": "Esta postulación ya tiene una matrícula. Actualiza la lista.",
  "matricula-no-vigente": "Solo se retira una matrícula vigente: esta ya cambió de estado. Actualiza la lista.",
  "motivo-obligatorio": "Escribe el motivo del retiro.",
}

/** Mensaje para el usuario: el propio del código si lo conocemos y, si no, el que envía el backend. */
export function mensajeErrorMatricula(codigo: string, mensajeBackend: string): string {
  return MENSAJES_ERROR[codigo] ?? mensajeBackend
}

/** Un código de verificación: grupos alfanuméricos separados por guiones (se normaliza en el backend). */
export const PATRON_CODIGO = /^[A-Za-z0-9-]{1,64}$/
