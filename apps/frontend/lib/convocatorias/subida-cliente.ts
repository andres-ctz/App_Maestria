/**
 * Subidas de documentos de la convocatoria desde el navegador (§5.3): UNA petición multipart a un route handler de Next
 * (`/subidas/convocatorias/...`), que comprueba origen, sesión y rol y reenvía el cuerpo en flujo al backend (D-150).
 */
import { interpretarRespuestaSubida, type ResultadoSubida } from "@/lib/actividades/tipos"
import { mensajeErrorDocumento, type DocumentoConvocatoriaApi, type VisibilidadDocumento } from "@/lib/convocatorias/documentos"

async function enviar(url: string, cuerpo: FormData): Promise<ResultadoSubida<{ documento: DocumentoConvocatoriaApi }>> {
  try {
    const r = await fetch(url, { method: "POST", body: cuerpo, credentials: "same-origin", cache: "no-store" })
    const datos = (await r.json().catch(() => null)) as unknown
    const res = interpretarRespuestaSubida<{ documento: DocumentoConvocatoriaApi }>(r.status, datos)
    return res.ok ? res : { ...res, mensaje: mensajeErrorDocumento(res.error, res.mensaje) }
  } catch {
    return { ok: false, estado: 0, error: "no-disponible", mensaje: "No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo." }
  }
}

export function subirDocumentoConvocatoria(convocatoriaId: string, datos: { archivo: File; titulo: string; visibilidad: VisibilidadDocumento; descripcion: string }) {
  const f = new FormData()
  f.append("titulo", datos.titulo.trim())
  f.append("visibilidad", datos.visibilidad)
  if (datos.descripcion.trim()) f.append("descripcion", datos.descripcion.trim())
  f.append("archivo", datos.archivo, datos.archivo.name)
  return enviar(`/subidas/convocatorias/${encodeURIComponent(convocatoriaId)}/documentos`, f)
}

export function reemplazarDocumentoConvocatoria(convocatoriaId: string, documentoId: string, datos: { archivo: File; motivo: string }) {
  const f = new FormData()
  if (datos.motivo.trim()) f.append("motivo", datos.motivo.trim())
  f.append("archivo", datos.archivo, datos.archivo.name)
  return enviar(`/subidas/convocatorias/${encodeURIComponent(convocatoriaId)}/documentos/${encodeURIComponent(documentoId)}/versiones`, f)
}
