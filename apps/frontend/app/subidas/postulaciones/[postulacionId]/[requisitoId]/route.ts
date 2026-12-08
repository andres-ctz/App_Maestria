import { reenviarSubida } from "@/lib/actividades/reenvio"

/** Documento de una postulación (§6.4, un archivo por petición). Solo el postulante; el backend comprueba que sea suya y su estado. */
export async function POST(req: Request, { params }: { params: Promise<{ postulacionId: string; requisitoId: string }> }) {
  const { postulacionId, requisitoId } = await params
  return reenviarSubida(req, "postulacion", postulacionId, requisitoId)
}
