import { reenviarSubida } from "@/lib/actividades/reenvio"

/** Archivo de la retroalimentación de una entrega (un archivo por petición). Solo el tutor; el backend comprueba el alcance y el estado del curso. */
export async function POST(req: Request, { params }: { params: Promise<{ entregaId: string }> }) {
  const { entregaId } = await params
  return reenviarSubida(req, "retroalimentacion", entregaId)
}
