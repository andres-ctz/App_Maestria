import { rutaBackendArchivoIntento } from "@/lib/actividades/rutas-api"
import { servirDescarga } from "@/lib/actividades/reenvio"

/** Descarga de un archivo de un intento de entrega (§10.3). El prefijo depende del rol activo; el backend comprueba el alcance y audita. */
export async function GET(_req: Request, { params }: { params: Promise<{ intentoId: string; archivoId: string }> }) {
  const { intentoId, archivoId } = await params
  return servirDescarga((rol) => rutaBackendArchivoIntento(rol, intentoId, archivoId))
}
