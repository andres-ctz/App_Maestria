import { rutaBackendArchivoRespuesta } from "@/lib/evaluaciones/rutas-api"
import { servirDescarga } from "@/lib/actividades/reenvio"

/** Descarga de un archivo de la respuesta a una pregunta abierta (§11, D-218). El prefijo depende del rol activo; el backend comprueba el alcance y audita. */
export async function GET(_req: Request, { params }: { params: Promise<{ intentoId: string; archivoId: string }> }) {
  const { intentoId, archivoId } = await params
  return servirDescarga((rol) => rutaBackendArchivoRespuesta(rol, intentoId, archivoId))
}
