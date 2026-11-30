import { cookies } from "next/headers"
import { COOKIE_SESION_BACKEND, urlBackend } from "@/lib/auth/constants"

/**
 * Llamada a la API desde el servidor de Next con el token de la sesión del usuario. El backend
 * decide los permisos; la interfaz solo muestra su respuesta.
 */
export type ResultadoApi<T> = { ok: true; datos: T } | { ok: false; estado: number; error: string; mensaje: string }

const MENSAJE_GENERICO = "No se pudo completar la operación. Inténtalo de nuevo."

export async function llamarApi<T>(ruta: string, init: RequestInit = {}): Promise<ResultadoApi<T>> {
  const base = urlBackend()
  if (!base) return { ok: false, estado: 503, error: "no-disponible", mensaje: "El backend no está configurado." }
  const token = (await cookies()).get(COOKIE_SESION_BACKEND)?.value
  try {
    const respuesta = await fetch(`${base}${ruta}`, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: {
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(token ? { cookie: `${COOKIE_SESION_BACKEND}=${encodeURIComponent(token)}` } : {}),
      },
    })
    const cuerpo = (await respuesta.json().catch(() => null)) as Record<string, unknown> | null
    if (respuesta.ok) return { ok: true, datos: cuerpo as T }
    const mensajeValidacion = Array.isArray(cuerpo?.message) ? String(cuerpo.message[0]) : null
    return {
      ok: false,
      estado: respuesta.status,
      error: typeof cuerpo?.error === "string" ? cuerpo.error : "error",
      mensaje: typeof cuerpo?.mensaje === "string" ? cuerpo.mensaje : (mensajeValidacion ?? MENSAJE_GENERICO),
    }
  } catch {
    return { ok: false, estado: 503, error: "no-disponible", mensaje: "El servicio no responde en este momento." }
  }
}

/** Atajo para escrituras con cuerpo JSON. */
export function enviarApi<T>(ruta: string, metodo: "POST" | "PUT", cuerpo: unknown = {}) {
  return llamarApi<T>(ruta, { method: metodo, body: JSON.stringify(cuerpo) })
}
