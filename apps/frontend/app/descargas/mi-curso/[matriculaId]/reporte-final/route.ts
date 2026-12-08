import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { COOKIE_SESION_BACKEND, urlBackend } from "@/lib/auth/constants"
import { leerSesion } from "@/lib/auth/session"
import { cabecerasContextoVisitante } from "@/lib/api/servidor"

const SIN_CACHE = { "cache-control": "no-store" }

/**
 * Descarga del reporte final del curso en PDF, solo para el propio estudiante (§12.8, D-388, D-420).
 * El navegador nunca habla con el backend: este manejador reenvía la sesión y el backend comprueba el permiso
 * (matrícula propia, no retirada, con todos los cierres publicados). La respuesta no se guarda en caché.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ matriculaId: string }> }) {
  const base = urlBackend()
  const sesion = await leerSesion()
  if (!base || !sesion) return new NextResponse("No autorizado", { status: 401, headers: SIN_CACHE })
  if (sesion.rolActivo !== "postulante") return new NextResponse("No autorizado", { status: 403, headers: SIN_CACHE })
  const { matriculaId } = await params
  const token = (await cookies()).get(COOKIE_SESION_BACKEND)?.value
  const respuesta = await fetch(`${base}/mi-curso/calificaciones/${encodeURIComponent(matriculaId)}/reporte-final`, {
    cache: "no-store",
    headers: { ...(token ? { cookie: `${COOKIE_SESION_BACKEND}=${encodeURIComponent(token)}` } : {}), ...(await cabecerasContextoVisitante()) },
  }).catch(() => null)
  if (!respuesta) return new NextResponse("El servicio no responde.", { status: 503, headers: SIN_CACHE })
  if (respuesta.status === 409) {
    return new NextResponse("El reporte final estará disponible cuando se publiquen las calificaciones de todas las asignaturas del curso.", { status: 409, headers: SIN_CACHE })
  }
  if (respuesta.status === 429) return new NextResponse("Demasiadas descargas. Espera un minuto e inténtalo de nuevo.", { status: 429, headers: SIN_CACHE })
  if (!respuesta.ok || !respuesta.body) {
    return new NextResponse("El reporte no existe o no tienes acceso.", { status: respuesta.status === 404 ? 404 : 403, headers: SIN_CACHE })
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
