/**
 * Subida de un documento de postulación desde el navegador (no importa nada de servidor): UNA petición multipart a un route
 * handler de Next (`/subidas/postulaciones/...`) que comprueba origen y sesión y reenvía el cuerpo en flujo al backend.
 * (Antes era una server action, que pasa por el proxy de Next y se recortaba a 10 MB.)
 */
import { TAMANO_MAXIMO_MB } from "@/lib/config/archivos"
import type { PostulacionApi } from "@/lib/postulaciones/tipos"

export type ResultadoSubidaPostulacion = { ok: true; postulacion: PostulacionApi } | { ok: false; mensaje: string }

/** Mismos mensajes que tenía la acción: 413 por tamaño y, si no, el texto del backend. */
export function interpretarSubidaPostulacion(estado: number, cuerpo: unknown): ResultadoSubidaPostulacion {
  const c = (cuerpo && typeof cuerpo === "object" ? cuerpo : {}) as Record<string, unknown>
  if (estado >= 200 && estado < 300 && c.postulacion) return { ok: true, postulacion: c.postulacion as PostulacionApi }
  if (estado === 413) return { ok: false, mensaje: `El archivo supera ${TAMANO_MAXIMO_MB} MB.` }
  const validacion = Array.isArray(c.message) ? String(c.message[0]) : null
  const mensaje = typeof c.mensaje === "string" ? c.mensaje : validacion
  return { ok: false, mensaje: mensaje ?? "No se pudo completar la operación. Inténtalo de nuevo." }
}

export async function subirDocumentoPostulacion(postulacionId: string, requisitoId: string, archivo: File): Promise<ResultadoSubidaPostulacion> {
  if (archivo.size === 0) return { ok: false, mensaje: "Elige un archivo." }
  if (archivo.size > TAMANO_MAXIMO_MB * 1024 * 1024) return { ok: false, mensaje: `El archivo supera ${TAMANO_MAXIMO_MB} MB.` }
  const f = new FormData()
  f.set("archivo", archivo, archivo.name)
  try {
    const r = await fetch(`/subidas/postulaciones/${encodeURIComponent(postulacionId)}/${encodeURIComponent(requisitoId)}`, { method: "POST", body: f, credentials: "same-origin", cache: "no-store" })
    return interpretarSubidaPostulacion(r.status, await r.json().catch(() => null))
  } catch {
    return { ok: false, mensaje: "No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo." }
  }
}
