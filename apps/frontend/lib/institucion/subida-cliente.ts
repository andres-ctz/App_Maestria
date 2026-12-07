/** Subida del logotipo desde el navegador: UNA petición multipart al manejador `/subidas/institucion/logotipo` (D-150, D-364). */
import { LOGOTIPO_MAX_MB } from "@/lib/institucion/tipos"

export type ResultadoSubidaLogotipo = { ok: true } | { ok: false; estado: number; error: string; mensaje: string }

const GENERICO = "No se pudo guardar el logotipo. Inténtalo de nuevo."

/** Convierte la respuesta en un resultado con mensaje en español (el backend ya manda `mensaje` en sus errores). */
export function interpretarRespuestaLogotipo(estado: number, cuerpo: unknown): ResultadoSubidaLogotipo {
  if (estado >= 200 && estado < 300) return { ok: true }
  const c = (cuerpo && typeof cuerpo === "object" ? cuerpo : {}) as Record<string, unknown>
  const error = typeof c.error === "string" ? c.error : ""
  const validacion = Array.isArray(c.message) ? String(c.message[0]) : null
  if (error === "archivo-grande" || (estado === 413 && typeof c.mensaje !== "string")) return { ok: false, estado, error: "archivo-grande", mensaje: `El logotipo supera el tamaño máximo de ${LOGOTIPO_MAX_MB} MB.` }
  if (estado === 401 || estado === 403) return { ok: false, estado, error: error || "no-autorizado", mensaje: "Tu sesión no tiene permiso para esta operación." }
  return { ok: false, estado, error, mensaje: typeof c.mensaje === "string" ? c.mensaje : (validacion ?? GENERICO) }
}

export async function subirLogotipo(archivo: File, version: number): Promise<ResultadoSubidaLogotipo> {
  const f = new FormData()
  f.append("version", String(version))
  f.append("archivo", archivo, archivo.name)
  try {
    const r = await fetch("/subidas/institucion/logotipo", { method: "POST", body: f, credentials: "same-origin", cache: "no-store" })
    return interpretarRespuestaLogotipo(r.status, await r.json().catch(() => null))
  } catch {
    return { ok: false, estado: 0, error: "no-disponible", mensaje: "No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo." }
  }
}
