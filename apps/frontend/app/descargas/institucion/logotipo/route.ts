import { NextResponse } from "next/server"
import { urlBackend } from "@/lib/auth/constants"
import { versionLogotipoValida } from "@/lib/institucion/tipos"

const SIN_CACHE = { "cache-control": "no-store" }

/**
 * Logotipo institucional (§3.1, D-363): público, sin sesión. No lee ni reenvía cookies. Solo sirve el PNG derivado vigente
 * que entrega el backend; una versión vieja es 404. La URL cambia con cada logotipo, así que la respuesta es inmutable.
 */
export async function GET(req: Request) {
  const base = urlBackend()
  if (!base) return new NextResponse("El servicio no responde.", { status: 503, headers: SIN_CACHE })
  const v = new URL(req.url).searchParams.get("v")
  if (!versionLogotipoValida(v)) return new NextResponse("El logotipo no existe.", { status: 404, headers: SIN_CACHE })
  const respuesta = await fetch(`${base}/institucion/logotipo?v=${v}`, { cache: "no-store", signal: AbortSignal.timeout(8000) }).catch(() => null)
  if (!respuesta) return new NextResponse("El servicio no responde.", { status: 503, headers: SIN_CACHE })
  if (!respuesta.ok || !respuesta.body) return new NextResponse("El logotipo no existe o ya no está vigente.", { status: respuesta.status === 404 ? 404 : 502, headers: SIN_CACHE })
  // Solo se entrega un PNG: cualquier otro tipo del backend se descarta.
  if (!/^image\/png\b/i.test(respuesta.headers.get("content-type") ?? "")) return new NextResponse("El logotipo no es válido.", { status: 502, headers: SIN_CACHE })

  const cabeceras = new Headers({
    "content-type": "image/png",
    "content-disposition": 'inline; filename="logotipo.png"',
    "x-content-type-options": "nosniff",
    "cache-control": "public, max-age=31536000, immutable",
  })
  const largo = respuesta.headers.get("content-length")
  if (largo) cabeceras.set("content-length", largo)
  return new NextResponse(respuesta.body, { status: 200, headers: cabeceras })
}
