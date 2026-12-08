import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { COOKIE_SESION_BACKEND, urlBackend } from "@/lib/auth/constants"
import { leerSesion } from "@/lib/auth/session"
import { cabecerasContextoVisitante } from "@/lib/api/servidor"
import { filtrosDeExportacion, parametrosReporte, tipoReporteValido } from "@/lib/reportes/tipos"

const TEXTO = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
const texto = (mensaje: string, estado: number) => new NextResponse(mensaje, { status: estado, headers: TEXTO })

/**
 * Exportación de un reporte a Excel o PDF (§17.3, D-345). El navegador nunca habla con el backend: este manejador comprueba el
 * rol activo, reenvía solo los filtros conocidos y la sesión, y transmite el archivo en flujo. El backend vuelve a validar el
 * alcance y los filtros, registra la exportación y limita las filas (422) y la frecuencia (429).
 */
export async function GET(req: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const base = urlBackend()
  const sesion = await leerSesion()
  if (!base || !sesion) return texto("No autorizado.", 401)
  const rol = sesion.rolActivo
  if (rol !== "admin" && rol !== "coordinador" && rol !== "tutor") return texto("No tienes acceso a las exportaciones de reportes.", 403)

  const { tipo } = await params
  const consulta = new URL(req.url).searchParams
  const formato = consulta.get("formato")
  if (!tipoReporteValido(tipo)) return texto("El reporte no existe.", 404)
  if (formato !== "xlsx" && formato !== "pdf") return texto("El formato debe ser xlsx o pdf.", 400)

  const q = new URLSearchParams({ formato, ...Object.fromEntries(parametrosReporte(filtrosDeExportacion(consulta))) })
  const token = (await cookies()).get(COOKIE_SESION_BACKEND)?.value
  const prefijo = rol === "tutor" ? "/tutor/reportes" : "/reportes"
  const respuesta = await fetch(`${base}${prefijo}/${encodeURIComponent(tipo)}/exportar?${q.toString()}`, {
    cache: "no-store",
    headers: { ...(token ? { cookie: `${COOKIE_SESION_BACKEND}=${encodeURIComponent(token)}` } : {}), ...(await cabecerasContextoVisitante()) },
  }).catch(() => null)
  if (!respuesta) return texto("El servicio no responde. Inténtalo de nuevo en unos minutos.", 503)
  if (!respuesta.ok || !respuesta.body) {
    // El mensaje del backend para 422 («El reporte tiene N filas…») ayuda a acotar los filtros; el resto se resume.
    if (respuesta.status === 422) {
      const cuerpo = (await respuesta.json().catch(() => null)) as { mensaje?: unknown } | null
      return texto(typeof cuerpo?.mensaje === "string" ? cuerpo.mensaje : "El reporte tiene demasiadas filas. Acota los filtros.", 422)
    }
    if (respuesta.status === 429) return texto("Demasiadas exportaciones seguidas. Espera un minuto y vuelve a intentarlo.", 429)
    if (respuesta.status === 401) return texto("Tu sesión venció. Vuelve a iniciar sesión.", 401)
    if (respuesta.status === 400) return texto("Los filtros no son válidos para este reporte.", 400)
    if (respuesta.status === 404) return texto("El reporte no existe o no se puede exportar.", 404)
    if (respuesta.status === 403) return texto("No tienes acceso a este reporte.", 403)
    return texto("El servicio no pudo generar el archivo. Intenta nuevamente.", 502)
  }

  const cabeceras = new Headers({
    "content-type": respuesta.headers.get("content-type") ?? (formato === "pdf" ? "application/pdf" : "application/octet-stream"),
    "content-disposition": respuesta.headers.get("content-disposition") ?? "attachment",
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
  })
  const largo = respuesta.headers.get("content-length")
  if (largo) cabeceras.set("content-length", largo)
  return new NextResponse(respuesta.body, { status: 200, headers: cabeceras })
}
