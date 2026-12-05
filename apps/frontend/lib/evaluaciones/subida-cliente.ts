/**
 * Subidas desde el navegador de los archivos de las evaluaciones (no importa nada de servidor). Cada una es UNA petición multipart
 * a un route handler de Next (`/subidas/evaluaciones/...`), que comprueba el origen y la sesión y reenvía el cuerpo en flujo al backend.
 */
import { interpretarRespuestaSubidaEvaluacion, type AdjuntosRespuestaApi, type CalificacionEvaluacionDetalleApi, type ResultadoSubidaEvaluacion } from "@/lib/evaluaciones/tipos"

async function enviar<T>(url: string, cuerpo: FormData): Promise<ResultadoSubidaEvaluacion<T>> {
  try {
    const r = await fetch(url, { method: "POST", body: cuerpo, credentials: "same-origin", cache: "no-store" })
    const datos = (await r.json().catch(() => null)) as unknown
    return interpretarRespuestaSubidaEvaluacion<T>(r.status, datos)
  } catch {
    return { ok: false, estado: 0, error: "no-disponible", mensaje: "No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo." }
  }
}

/** Un archivo a la respuesta de una pregunta abierta (D-200). Devuelve la pregunta con sus adjuntos vigentes. */
export function subirArchivoDeRespuesta(intentoId: string, preguntaIntentoId: string, archivo: File) {
  const f = new FormData()
  f.append("archivo", archivo, archivo.name)
  return enviar<AdjuntosRespuestaApi>(`/subidas/evaluaciones/intentos/${encodeURIComponent(intentoId)}/${encodeURIComponent(preguntaIntentoId)}`, f)
}

/** Archivo de la retroalimentación de una calificación (D-215); el motivo es obligatorio con las calificaciones publicadas. */
export function subirArchivoRetroalimentacionEvaluacion(calificacionId: string, datos: { archivo: File; motivo: string }) {
  const f = new FormData()
  if (datos.motivo.trim()) f.append("motivo", datos.motivo.trim())
  f.append("archivo", datos.archivo, datos.archivo.name)
  return enviar<{ calificacion: CalificacionEvaluacionDetalleApi }>(`/subidas/evaluaciones/calificaciones/${encodeURIComponent(calificacionId)}`, f)
}
