import { reenviarSubida } from "@/lib/actividades/reenvio"

/**
 * Envío de un intento (D-150): una sola petición con hasta cinco archivos. Solo el estudiante. Se comprueba el origen y la
 * sesión, y el cuerpo se reenvía en flujo al backend, que valida matrícula, plazo, intentos y archivos.
 */
export async function POST(req: Request, { params }: { params: Promise<{ actividadId: string }> }) {
  const { actividadId } = await params
  return reenviarSubida(req, "intento", actividadId)
}
