/** Documentos de la convocatoria (§5.3, D-309…D-316) para componentes de cliente. Sin dependencias de servidor. */
import { MAX_BYTES_ARCHIVO, tamanoLegible } from "@/lib/actividades/tipos"
import { TAMANO_MAXIMO_MB } from "@/lib/postulaciones/tipos"

export type VisibilidadDocumento = "publico" | "privado"

export const etiquetaVisibilidad: Record<VisibilidadDocumento, string> = { publico: "Público", privado: "Privado" }

export interface PersonaApi {
  id: string
  nombres: string
  apellidos: string
}

export interface VersionDocumentoApi {
  id: string
  numero: number
  vigente: boolean
  nombre: string
  tipoMime: string
  tamano: number
  formato: string
  subidoPor: PersonaApi
  creadoEn: string
  retiradoEn: string | null
  motivo: string | null
}

export interface DocumentoConvocatoriaApi {
  id: string
  convocatoriaId: string
  titulo: string
  descripcion: string | null
  visibilidad: VisibilidadDocumento
  estado: "activo" | "archivado"
  orden: number
  creadoEn: string
  creadoPor: PersonaApi
  archivadoEn: string | null
  archivadoPor: PersonaApi | null
  motivoArchivo: string | null
  versionVigente: VersionDocumentoApi | null
  versiones: VersionDocumentoApi[]
}

/** Documento tal como lo ve el catálogo público: solo la versión vigente. */
export interface DocumentoPublico {
  id: string
  titulo: string
  descripcion: string | null
  nombre: string
  tipoMime: string
  tamano: number
  version: number
  fecha: string
}

export const MAX_DOCUMENTOS_ACTIVOS = 20
export const EXTENSIONES_DOCUMENTO = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".jpg", ".jpeg", ".png", ".zip"] as const
export const ACCEPT_DOCUMENTO = EXTENSIONES_DOCUMENTO.join(",")
export const TEXTO_FORMATOS_DOCUMENTO = "PDF, Word, Excel, JPG, PNG o ZIP"

/** Problema de un archivo antes de enviarlo (el backend vuelve a validarlo y analiza su contenido). */
export function problemaDeDocumento(a: { name: string; size: number }): string | null {
  const punto = a.name.lastIndexOf(".")
  const ext = punto > 0 ? a.name.slice(punto).toLowerCase() : ""
  if (!(EXTENSIONES_DOCUMENTO as readonly string[]).includes(ext)) return `«${a.name}» no es un formato admitido. Usa ${TEXTO_FORMATOS_DOCUMENTO}.`
  if (a.size === 0) return `«${a.name}» está vacío.`
  if (a.size > MAX_BYTES_ARCHIVO) return `«${a.name}» supera ${TAMANO_MAXIMO_MB} MB.`
  return null
}

/** Formato corto para mostrar: la extensión del nombre en mayúsculas (PDF, DOCX…). */
export function formatoDeNombre(nombre: string): string {
  const punto = nombre.lastIndexOf(".")
  return punto > 0 ? nombre.slice(punto + 1).toUpperCase() : "Archivo"
}

/** Texto de un archivo: «PDF, 1,2 MB» (coma decimal). */
export function descripcionArchivo(nombre: string, tamano: number): string {
  return `${formatoDeNombre(nombre)}, ${tamanoLegible(tamano)}`
}

const MENSAJES_DOCUMENTO: Record<string, string> = {
  "convocatoria-solo-lectura": "La convocatoria está cerrada o cancelada: sus documentos ya no se pueden cambiar.",
  "documento-archivado": "El documento está archivado. Restáuralo para poder cambiarlo.",
  "limite-documentos": `Una convocatoria admite hasta ${MAX_DOCUMENTOS_ACTIVOS} documentos activos. Archiva alguno antes de agregar o restaurar otro.`,
  "version-cambiada": "Alguien cambió este documento mientras lo reemplazabas. Revisa la versión vigente e inténtalo de nuevo.",
}

/** Mensaje claro para los errores 409 de los documentos; el resto conserva el texto del backend. */
export function mensajeErrorDocumento(codigo: string, mensajeBackend: string): string {
  return MENSAJES_DOCUMENTO[codigo] ?? mensajeBackend
}
