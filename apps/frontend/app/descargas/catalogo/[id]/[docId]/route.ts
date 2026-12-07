import { NextResponse } from "next/server"
import { urlBackend } from "@/lib/auth/constants"
import { cabecerasContextoVisitante } from "@/lib/api/servidor"
import { idValido } from "@/lib/actividades/tipos"

/**
 * Descarga pública de un documento de una convocatoria del catálogo (§5.4, D-314): sin sesión, solo la versión vigente de
 * un documento público y activo. No lee ni reenvía cookies; el backend decide si la convocatoria y el documento se muestran.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; docId: string }> }) {
  const base = urlBackend()
  if (!base) return new NextResponse("El servicio no responde.", { status: 503, headers: { "cache-control": "no-store" } })
  const { id, docId } = await params
  if (!idValido(id) || !idValido(docId)) return new NextResponse("El documento no existe.", { status: 404, headers: { "cache-control": "no-store" } })
  const respuesta = await fetch(`${base}/catalogo/convocatorias/${encodeURIComponent(id)}/documentos/${encodeURIComponent(docId)}/archivo`, { cache: "no-store", headers: await cabecerasContextoVisitante() }).catch(() => null)
  if (!respuesta) return new NextResponse("El servicio no responde.", { status: 503, headers: { "cache-control": "no-store" } })
  if (!respuesta.ok || !respuesta.body) return new NextResponse("El documento no existe o ya no está publicado.", { status: respuesta.status === 404 ? 404 : 502, headers: { "cache-control": "no-store" } })

  const disposicion = respuesta.headers.get("content-disposition") ?? ""
  const cabeceras = new Headers({
    "content-type": respuesta.headers.get("content-type") ?? "application/octet-stream",
    "content-disposition": /^attachment/i.test(disposicion) ? disposicion : "attachment",
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  })
  const largo = respuesta.headers.get("content-length")
  if (largo) cabeceras.set("content-length", largo)
  return new NextResponse(respuesta.body, { status: 200, headers: cabeceras })
}
