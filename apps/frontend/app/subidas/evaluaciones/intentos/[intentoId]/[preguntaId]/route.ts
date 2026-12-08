import { reenviarSubida } from "@/lib/actividades/reenvio"

/**
 * Archivo de la respuesta a una pregunta abierta (D-200): uno por petición. Solo el estudiante. Se comprueba el origen y la sesión,
 * y el cuerpo se reenvía en flujo al backend, que valida intento en curso, plazo, formatos, tamaño y cantidad.
 */
export async function POST(req: Request, { params }: { params: Promise<{ intentoId: string; preguntaId: string }> }) {
  const { intentoId, preguntaId } = await params
  return reenviarSubida(req, "respuesta-evaluacion", intentoId, preguntaId)
}
