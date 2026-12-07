import { isIP } from "node:net"
import { cookies, headers } from "next/headers"
import { COOKIE_SESION_BACKEND, urlBackend } from "@/lib/auth/constants"

/**
 * Llamada a la API desde el servidor de Next con el token de la sesión del usuario. El backend
 * decide los permisos; la interfaz solo muestra su respuesta.
 */
export type ResultadoApi<T> = { ok: true; datos: T } | { ok: false; estado: number; error: string; mensaje: string; motivos?: unknown[] }

const MENSAJE_GENERICO = "No se pudo completar la operación. Inténtalo de nuevo."

export async function llamarApi<T>(ruta: string, init: RequestInit = {}): Promise<ResultadoApi<T>> {
  const base = urlBackend()
  if (!base) return { ok: false, estado: 503, error: "no-disponible", mensaje: "El backend no está configurado." }
  const token = (await cookies()).get(COOKIE_SESION_BACKEND)?.value
  try {
    const respuesta = await fetch(`${base}${ruta}`, {
      ...init,
      cache: "no-store",
      // Las subidas pasan por el antivirus (D-050): se les da más tiempo.
      signal: AbortSignal.timeout(init.body instanceof FormData ? 60_000 : 8000),
      headers: {
        ...Object.fromEntries(new Headers(init.headers).entries()),
        // Con FormData (subida de archivos) fetch pone el multipart con su delimitador.
        ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}),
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
      // El 409 «no-se-puede-cerrar» (§12.5) trae la lista de condiciones pendientes.
      ...(Array.isArray(cuerpo?.motivos) ? { motivos: cuerpo.motivos } : {}),
    }
  } catch {
    return { ok: false, estado: 503, error: "no-disponible", mensaje: "El servicio no responde en este momento." }
  }
}

/** Atajo para escrituras con cuerpo JSON. */
export function enviarApi<T>(ruta: string, metodo: "POST" | "PUT" | "PATCH", cuerpo: unknown = {}) {
  return llamarApi<T>(ruta, { method: metodo, body: JSON.stringify(cuerpo) })
}

/**
 * IP del visitante para que los límites de solicitudes y el registro del backend cuenten por visitante.
 * El primer elemento de x-forwarded-for lo puede poner el cliente, así que se cuenta desde la derecha:
 * PROXIES_DELANTE_DE_NEXT (entero >= 0, por defecto 0) es el número de proxies de confianza delante de Next.
 * Con 0 no se reenvía ninguna IP. Nunca se usa x-real-ip. Si el valor no es una IP válida, devuelve undefined.
 */
export async function ipVisitante(): Promise<string | undefined> {
  const crudo = process.env.PROXIES_DELANTE_DE_NEXT?.trim() ?? "0"
  if (!/^\d+$/.test(crudo)) return undefined
  const proxies = Number(crudo)
  if (proxies < 1) return undefined
  const partes = ((await headers()).get("x-forwarded-for") ?? "").split(",").map((p) => p.trim())
  const ip = partes.at(-proxies)
  return ip && isIP(ip) ? ip : undefined
}

/** Cabecera con la IP del visitante (ver ipVisitante). */
export async function cabeceraIpVisitante(): Promise<Record<string, string>> {
  const ip = await ipVisitante()
  return ip ? { "x-forwarded-for": ip } : {}
}
