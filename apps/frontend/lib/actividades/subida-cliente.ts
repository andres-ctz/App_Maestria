/**
 * Subidas desde el navegador (no importa nada de servidor). Cada una es UNA petición multipart a un route handler de Next
 * (`/subidas/...`), que comprueba el origen y la sesión y reenvía el cuerpo en flujo al backend (D-150).
 */
import { interpretarRespuestaSubida, type ActividadTutorApi, type CalificacionDetalleApi, type IntentoEnviadoApi, type ResultadoSubida } from "@/lib/actividades/tipos"

async function enviar<T>(url: string, cuerpo: FormData): Promise<ResultadoSubida<T>> {
  try {
    const r = await fetch(url, { method: "POST", body: cuerpo, credentials: "same-origin", cache: "no-store" })
    const datos = (await r.json().catch(() => null)) as unknown
    return interpretarRespuestaSubida<T>(r.status, datos)
  } catch {
    return { ok: false, estado: 0, error: "no-disponible", mensaje: "No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo." }
  }
}

export function enviarIntento(actividadId: string, datos: { archivos: File[]; comentario: string; intentosVistos: number }) {
  const f = new FormData()
  for (const a of datos.archivos) f.append("archivos", a, a.name)
  if (datos.comentario.trim()) f.append("comentario", datos.comentario.trim())
  f.append("intentosVistos", String(datos.intentosVistos))
  return enviar<IntentoEnviadoApi>(`/subidas/actividades/${encodeURIComponent(actividadId)}/intentos`, f)
}

export function subirAdjunto(actividadId: string, datos: { archivo: File; motivo: string }) {
  const f = new FormData()
  if (datos.motivo.trim()) f.append("motivo", datos.motivo.trim())
  f.append("archivo", datos.archivo, datos.archivo.name)
  return enviar<{ actividad: ActividadTutorApi }>(`/subidas/actividades/${encodeURIComponent(actividadId)}/adjuntos`, f)
}

/** Archivo de la retroalimentación de una entrega (D-165); el motivo es obligatorio con las calificaciones publicadas. */
export function subirArchivoRetroalimentacion(entregaId: string, datos: { archivo: File; motivo: string }) {
  const f = new FormData()
  if (datos.motivo.trim()) f.append("motivo", datos.motivo.trim())
  f.append("archivo", datos.archivo, datos.archivo.name)
  return enviar<{ calificacion: CalificacionDetalleApi }>(`/subidas/entregas/${encodeURIComponent(entregaId)}/retroalimentacion`, f)
}
