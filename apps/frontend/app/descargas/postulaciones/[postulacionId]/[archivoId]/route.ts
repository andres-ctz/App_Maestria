import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { COOKIE_SESION_BACKEND, urlBackend } from "@/lib/auth/constants"
import { leerSesion } from "@/lib/auth/session"
import { cabecerasContextoVisitante } from "@/lib/api/servidor"

/**
 * Descarga de un archivo de postulación (§15.6). El navegador nunca habla con el backend: este
 * manejador reenvía la sesión y el backend comprueba el permiso (dueño o revisor del programa).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ postulacionId: string; archivoId: string }> }) {
  const base = urlBackend()
  const sesion = await leerSesion()
  if (!base || !sesion) return new NextResponse("No autorizado", { status: 401 })
  const { postulacionId, archivoId } = await params
  const token = (await cookies()).get(COOKIE_SESION_BACKEND)?.value
  // El postulante descarga desde «mis postulaciones»; el administrador y el coordinador, desde la revisión.
  const prefijo = sesion.rolActivo === "postulante" ? "mis-postulaciones" : "postulaciones"
  const respuesta = await fetch(`${base}/${prefijo}/${encodeURIComponent(postulacionId)}/archivos/${encodeURIComponent(archivoId)}`, {
    cache: "no-store",
    headers: { ...(token ? { cookie: `${COOKIE_SESION_BACKEND}=${encodeURIComponent(token)}` } : {}), ...(await cabecerasContextoVisitante()) },
  }).catch(() => null)
  if (!respuesta) return new NextResponse("El servicio no responde.", { status: 503 })
  if (!respuesta.ok || !respuesta.body) return new NextResponse("El archivo no existe o no tienes acceso.", { status: respuesta.status === 404 ? 404 : 403 })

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
