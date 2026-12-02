import { rutaBackendAdjunto } from "@/lib/actividades/rutas-api"
import { servirDescarga } from "@/lib/actividades/reenvio"

/**
 * Descarga de un adjunto de actividad (§10). El navegador nunca habla con el backend: el prefijo depende del rol activo
 * (tutor, estudiante, administrador o coordinador) y el backend comprueba el alcance.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ actividadId: string; archivoId: string }> }) {
  const { actividadId, archivoId } = await params
  return servirDescarga((rol) => rutaBackendAdjunto(rol, actividadId, archivoId))
}
