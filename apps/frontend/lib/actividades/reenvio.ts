import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { COOKIE_SESION_BACKEND, urlBackend } from "@/lib/auth/constants"
import { leerSesion } from "@/lib/auth/session"
import { cabecerasContextoVisitante } from "@/lib/api/servidor"
import { idValido, mensajeErrorActividad } from "@/lib/actividades/tipos"
import { limitarBytes, origenPermitido, SUBIDAS, type TipoSubida } from "@/lib/actividades/rutas-api"
import type { Role } from "@/lib/types"

/** Solo servidor. El navegador nunca habla con el backend: estos manejadores reenvían la sesión y el backend decide el permiso. */

const json = (estado: number, error: string, mensaje = mensajeErrorActividad(error, "No se pudo completar la operación.")) =>
  NextResponse.json({ error, mensaje }, { status: estado, headers: { "cache-control": "no-store" } })

/**
 * Descarga de un archivo (adjunto de actividad o archivo de un intento). `ruta` se calcula con el rol activo de la sesión;
 * si el rol no tiene ruta, 404. El cuerpo se reenvía en flujo y siempre como adjunto.
 */
export async function servirDescarga(ruta: (rol: Role) => string | null): Promise<Response> {
  const base = urlBackend()
  const sesion = await leerSesion()
  if (!base || !sesion) return new NextResponse("No autorizado", { status: 401 })
  const destino = ruta(sesion.rolActivo)
  if (!destino) return new NextResponse("El archivo no existe o no tienes acceso.", { status: 404 })
  const token = (await cookies()).get(COOKIE_SESION_BACKEND)?.value
  const respuesta = await fetch(`${base}${destino}`, {
    cache: "no-store",
    headers: { ...(token ? { cookie: `${COOKIE_SESION_BACKEND}=${encodeURIComponent(token)}` } : {}), ...(await cabecerasContextoVisitante()) },
  }).catch(() => null)
  if (!respuesta) return new NextResponse("El servicio no responde.", { status: 503 })
  // 401 (sesión vencida) se propaga como 401; 404 como 404; el resto, como 403.
  if (!respuesta.ok || !respuesta.body) return new NextResponse(respuesta.status === 401 ? "Tu sesión venció. Vuelve a iniciar sesión." : "El archivo no existe o no tienes acceso.", { status: respuesta.status === 401 ? 401 : respuesta.status === 404 ? 404 : 403 })

  const cabeceras = new Headers({
    "content-type": respuesta.headers.get("content-type") ?? "application/octet-stream",
    "content-disposition": respuesta.headers.get("content-disposition") ?? "attachment",
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
  })
  const largo = respuesta.headers.get("content-length")
  if (largo) cabeceras.set("content-length", largo)
  return new NextResponse(respuesta.body, { status: 200, headers: cabeceras })
}

/**
 * Subida en UNA petición (D-150): comprueba método, `Origin`, sesión y rol, y reenvía el cuerpo multipart en flujo al backend,
 * sin cargarlo en memoria (`duplex: "half"`). El backend vuelve a validar alcance, plazo, intentos y archivos.
 * Devuelve la respuesta JSON del backend tal cual (errores `{ error, mensaje }`).
 */
export async function reenviarSubida(req: Request, tipo: TipoSubida, ...ids: unknown[]): Promise<Response> {
  const destino = SUBIDAS[tipo]
  const base = urlBackend()
  if (!base) return json(503, "no-disponible")
  if (req.method !== "POST") return json(405, "metodo-no-permitido")
  if (!origenPermitido(req.headers)) return json(403, "origen-no-permitido")
  if (ids.length !== destino.ids || !ids.every(idValido)) return json(404, "no-encontrado")
  const sesion = await leerSesion()
  if (!sesion) return json(401, "no-autorizado")
  if (!destino.roles.includes(sesion.rolActivo)) return json(403, "no-autorizado")

  const tipoContenido = req.headers.get("content-type") ?? ""
  if (!/^multipart\/form-data;\s*boundary=/i.test(tipoContenido)) return json(415, "formato-no-permitido", "La petición debe enviarse como formulario con archivos.")
  const largo = req.headers.get("content-length")
  if (largo !== null && !/^\d+$/.test(largo)) return json(400, "longitud-invalida")
  if (largo !== null && Number(largo) > destino.maxBytes) return json(413, "archivo-grande")
  if (!req.body) return json(400, "archivos-requeridos")

  const token = (await cookies()).get(COOKIE_SESION_BACKEND)?.value
  const { flujo, excedido } = limitarBytes(destino.maxBytes)
  try {
    const init: RequestInit & { duplex: "half" } = {
      method: "POST",
      cache: "no-store",
      duplex: "half",
      body: req.body.pipeThrough(flujo),
      // Sin tope corto: subir cinco archivos grandes por una red lenta puede tardar. Solo se corta una petición atascada.
      signal: AbortSignal.timeout(15 * 60_000),
      headers: {
        "content-type": tipoContenido,
        ...(largo !== null ? { "content-length": largo } : {}),
        ...(token ? { cookie: `${COOKIE_SESION_BACKEND}=${encodeURIComponent(token)}` } : {}),
        ...(await cabecerasContextoVisitante()),
      },
    }
    const respuesta = await fetch(`${base}${destino.ruta(ids as string[])}`, init)
    const cuerpo = await respuesta.text()
    return new NextResponse(cuerpo, { status: respuesta.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } })
  } catch (e) {
    if (excedido()) return json(413, "archivo-grande")
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return json(504, "tiempo-agotado")
    return json(503, "no-disponible")
  }
}
