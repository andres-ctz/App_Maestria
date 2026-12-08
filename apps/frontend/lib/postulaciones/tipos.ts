/** Tipos y etiquetas de postulaciones (§6) para componentes de cliente. Sin dependencias de servidor. */
import type { EstadoConvocatoriaApi } from "@/lib/convocatorias/tipos"

export type EstadoPostulacionApi =
  | "borrador"
  | "recibida"
  | "en_revision"
  | "pendiente_correccion"
  | "validada"
  | "admitida"
  | "no_admitida"
  | "lista_espera"

export type EstadoDocumentoApi = "pendiente" | "aprobado" | "rechazado"

/** Los ocho estados de D-016. */
export const etiquetaEstadoPostulacion: Record<EstadoPostulacionApi, string> = {
  borrador: "Borrador",
  recibida: "Recibida",
  en_revision: "En revisión",
  pendiente_correccion: "Pendiente de corrección",
  validada: "Validada",
  admitida: "Admitida",
  no_admitida: "No admitida",
  lista_espera: "En lista de espera",
}

export const tonoEstadoPostulacion = {
  borrador: "neutral",
  recibida: "info",
  en_revision: "info",
  pendiente_correccion: "warning",
  validada: "success",
  admitida: "success",
  no_admitida: "danger",
  lista_espera: "warning",
} as const satisfies Record<EstadoPostulacionApi, "success" | "warning" | "danger" | "neutral" | "info">

export const etiquetaEstadoDocumento: Record<EstadoDocumentoApi, string> = {
  pendiente: "Por revisar",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
}

export const tonoEstadoDocumento = {
  pendiente: "neutral",
  aprobado: "success",
  rechazado: "danger",
} as const satisfies Record<EstadoDocumentoApi, "success" | "danger" | "neutral">

export interface ArchivoPostulacion {
  id: string
  nombre: string
  tamano: number
  formato: string
  subidoEn: string
  /** Fecha (ISO) en que la política de retención borró el contenido (D-404); nulo mientras exista. */
  eliminadoEn?: string | null
}

export interface DocumentoPostulacionApi {
  requisito: { id: string; nombre: string; descripcion: string | null; obligatorio: boolean; variosArchivos: boolean; indicaciones: string | null }
  documentoId: string | null
  estado: EstadoDocumentoApi | null
  enCorreccion: boolean
  archivos: ArchivoPostulacion[]
  ultimaRevision: { resultado: EstadoDocumentoApi; observacion: string | null; creadoEn: string; revisor: string } | null
}

export interface PostulacionApi {
  id: string
  estado: EstadoPostulacionApi
  creadoEn: string
  enviadaEn: string | null
  motivoCorreccion: string | null
  convocatoria: {
    id: string
    nombre: string
    estado: EstadoConvocatoriaApi
    aperturaPostulaciones: string | null
    cierrePostulaciones: string | null
    programa: { id: string; codigo: string; nombre: string }
  }
  postulante: { id: string; nombres: string; apellidos: string; correo: string; telefono: string; identificacion: string }
  /** Una postulación anonimizada por retención trae `{"anonimizado": true}` (D-405): usa `datosPersonalesEnviados`. */
  datosEnviados: Record<string, string | boolean | null> | null
  documentos: DocumentoPostulacionApi[]
  historial: { estadoAnterior: EstadoPostulacionApi | null; estadoNuevo: EstadoPostulacionApi; motivo: string | null; creadoEn: string; actor: string | null }[]
}

export interface PostulacionResumenApi {
  id: string
  estado: EstadoPostulacionApi
  enviadaEn: string | null
  convocatoria: { id: string; nombre: string; estado: EstadoConvocatoriaApi; cierrePostulaciones: string | null; programa: { codigo: string; nombre: string } }
  postulante: { nombres: string; apellidos: string; correo: string; identificacion: string }
  documentos: { obligatorios: number; aprobados: number; rechazados: number }
}

/** Formatos y tamaño aceptados (§15.2, D-049). El backend los vuelve a comprobar. */
export const ACEPTA_ARCHIVOS = ".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.zip"
export { TAMANO_MAXIMO_MB } from "@/lib/config/archivos"

export function tamanoLegible(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`
}

/** Enlace de descarga (pasa por el servidor de Next, que reenvía la sesión al backend). */
export const urlDescarga = (postulacionId: string, archivoId: string) =>
  `/descargas/postulaciones/${encodeURIComponent(postulacionId)}/${encodeURIComponent(archivoId)}`

/** Datos personales de lo enviado; nulo si no hay o si la postulación fue anonimizada. */
export function datosPersonalesEnviados(datos: PostulacionApi["datosEnviados"]): Record<string, string | null> | null {
  if (!datos || datos.anonimizado === true) return null
  const limpios: Record<string, string | null> = {}
  for (const [k, v] of Object.entries(datos)) if (typeof v === "string" || v === null) limpios[k] = v
  return limpios
}
