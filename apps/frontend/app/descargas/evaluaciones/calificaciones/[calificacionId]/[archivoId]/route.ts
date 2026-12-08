import { rutaBackendArchivoRetroalimentacionEvaluacion } from "@/lib/evaluaciones/rutas-api"
import { servirDescarga } from "@/lib/actividades/reenvio"

/** Descarga de un archivo de retroalimentación de una evaluación (D-215). El prefijo depende del rol activo; el backend comprueba el alcance, la publicación y audita. */
export async function GET(_req: Request, { params }: { params: Promise<{ calificacionId: string; archivoId: string }> }) {
  const { calificacionId, archivoId } = await params
  return servirDescarga((rol) => rutaBackendArchivoRetroalimentacionEvaluacion(rol, calificacionId, archivoId))
}
