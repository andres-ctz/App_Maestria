import { reenviarSubida } from "@/lib/actividades/reenvio"

/** Documento nuevo de una convocatoria (§5.3, un archivo por petición). Solo gestión; el backend comprueba el alcance y el estado. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return reenviarSubida(req, "documento-convocatoria", id)
}
