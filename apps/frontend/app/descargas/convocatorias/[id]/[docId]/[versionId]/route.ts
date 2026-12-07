import { rutaBackendDocumentoConvocatoria } from "@/lib/actividades/rutas-api"
import { servirDescarga } from "@/lib/actividades/reenvio"

/**
 * Descarga de gestión de una versión de un documento de la convocatoria (§5.3). Solo administrador y coordinador;
 * el backend comprueba el alcance, también para documentos archivados y convocatorias cerradas.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; docId: string; versionId: string }> }) {
  const { id, docId, versionId } = await params
  return servirDescarga((rol) => rutaBackendDocumentoConvocatoria(rol, id, docId, versionId))
}
