import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { COOKIE_SESION_BACKEND, urlBackend } from "@/lib/auth/constants"
import { leerSesion } from "@/lib/auth/session"
import { cabecerasContextoVisitante } from "@/lib/api/servidor"

/**
 * Descarga del comprobante de una matrícula (§8, D-033) para el administrador y el coordinador.
 * El navegador nunca habla con el backend: este manejador reenvía la sesión y el backend comprueba
 * el permiso. La respuesta no se guarda en caché.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const base = urlBackend()
  const sesion = await leerSesion()
  if (!base || !sesion) return new NextResponse("No autorizado", { status: 401, headers: { "cache-control": "no-store" } })
  if (sesion.rolActivo !== "admin" && sesion.rolActivo !== "coordinador") return new NextResponse("No autorizado", { status: 403, headers: { "cache-control": "no-store" } })
  const { id } = await params
  const token = (await cookies()).get(COOKIE_SESION_BACKEND)?.value
  const respuesta = await fetch(`${base}/matriculas/${encodeURIComponent(id)}/comprobante`, {
    cache: "no-store",
    headers: { ...(token ? { cookie: `${COOKIE_SESION_BACKEND}=${encodeURIComponent(token)}` } : {}), ...(await cabecerasContextoVisitante()) },
  }).catch(() => null)
  if (!respuesta) return new NextResponse("El servicio no responde.", { status: 503, headers: { "cache-control": "no-store" } })
  if (!respuesta.ok || !respuesta.body) {
    return new NextResponse("El comprobante no existe o no tienes acceso.", { status: respuesta.status === 404 ? 404 : 403, headers: { "cache-control": "no-store" } })
  }

  const cabeceras = new Headers({
    "content-type": respuesta.headers.get("content-type") ?? "application/pdf",
    "content-disposition": respuesta.headers.get("content-disposition") ?? "attachment",
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
  })
  const largo = respuesta.headers.get("content-length")
  if (largo) cabeceras.set("content-length", largo)
  return new NextResponse(respuesta.body, { status: 200, headers: cabeceras })
}
