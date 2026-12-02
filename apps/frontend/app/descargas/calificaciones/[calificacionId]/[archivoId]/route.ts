import { rutaBackendArchivoRetroalimentacion } from "@/lib/actividades/rutas-api"
import { servirDescarga } from "@/lib/actividades/reenvio"

/** Descarga de un archivo de retroalimentación (D-165). El prefijo depende del rol activo; el backend comprueba el alcance, la publicación y audita. */
export async function GET(_req: Request, { params }: { params: Promise<{ calificacionId: string; archivoId: string }> }) {
  const { calificacionId, archivoId } = await params
  return servirDescarga((rol) => rutaBackendArchivoRetroalimentacion(rol, calificacionId, archivoId))
}
