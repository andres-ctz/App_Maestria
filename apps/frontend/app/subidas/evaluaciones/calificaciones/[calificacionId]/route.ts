import { reenviarSubida } from "@/lib/actividades/reenvio"

/** Archivo de la retroalimentación de la calificación de una evaluación (D-215): uno por petición. Solo el tutor; el backend comprueba el alcance y el estado del curso. */
export async function POST(req: Request, { params }: { params: Promise<{ calificacionId: string }> }) {
  const { calificacionId } = await params
  return reenviarSubida(req, "retro-evaluacion", calificacionId)
}
