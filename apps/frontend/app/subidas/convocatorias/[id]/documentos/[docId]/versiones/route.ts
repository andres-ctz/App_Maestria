import { reenviarSubida } from "@/lib/actividades/reenvio"

/** Nueva versión de un documento de la convocatoria (§5.3, §15.5): conserva las anteriores. Solo gestión. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params
  return reenviarSubida(req, "version-documento-convocatoria", id, docId)
}
