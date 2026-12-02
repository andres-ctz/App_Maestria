import { reenviarSubida } from "@/lib/actividades/reenvio"

/** Adjunto de una actividad (un archivo por petición). Solo el tutor; el backend comprueba el alcance y el estado del curso. */
export async function POST(req: Request, { params }: { params: Promise<{ actividadId: string }> }) {
  const { actividadId } = await params
  return reenviarSubida(req, "adjunto", actividadId)
}
