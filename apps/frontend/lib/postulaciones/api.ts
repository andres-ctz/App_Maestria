import { enviarApi, llamarApi } from "@/lib/api/servidor"
import type { PostulacionApi, PostulacionResumenApi } from "@/lib/postulaciones/tipos"

export * from "@/lib/postulaciones/tipos"

/** Llamadas de postulaciones (§6). Solo servidor: llevan la sesión del usuario. */

const id = encodeURIComponent
type Resp = { postulacion: PostulacionApi }

// ------------------------------------------------------------------ postulante
export const listarMisPostulaciones = (historicas = false) =>
  llamarApi<PostulacionApi[]>(`/mis-postulaciones${historicas ? "?historicas=true" : ""}`)
export const crearPostulacion = (convocatoriaId: string) => enviarApi<Resp>("/mis-postulaciones", "POST", { convocatoriaId })
export const subirArchivo = (postulacionId: string, requisitoId: string, archivo: File) => {
  const cuerpo = new FormData()
  cuerpo.set("archivo", archivo, archivo.name)
  return llamarApi<Resp>(`/mis-postulaciones/${id(postulacionId)}/documentos/${id(requisitoId)}/archivos`, { method: "POST", body: cuerpo })
}
export const quitarArchivo = (postulacionId: string, archivoId: string) =>
  enviarApi<Resp>(`/mis-postulaciones/${id(postulacionId)}/archivos/${id(archivoId)}/quitar`, "POST")
export const enviarPostulacion = (postulacionId: string) => enviarApi<Resp>(`/mis-postulaciones/${id(postulacionId)}/enviar`, "POST")
export const reenviarCorreccion = (postulacionId: string) => enviarApi<Resp>(`/mis-postulaciones/${id(postulacionId)}/reenviar`, "POST")
export const descartarPostulacion = (postulacionId: string) => enviarApi(`/mis-postulaciones/${id(postulacionId)}/descartar`, "POST")

// ------------------------------------------------------------------ revisión
export const listarPostulaciones = () => llamarApi<PostulacionResumenApi[]>("/postulaciones")
export const obtenerPostulacion = (postulacionId: string) => llamarApi<Resp>(`/postulaciones/${id(postulacionId)}`)
export const revisarDocumento = (postulacionId: string, documentoId: string, resultado: "aprobado" | "rechazado", observacion?: string) =>
  enviarApi<Resp>(`/postulaciones/${id(postulacionId)}/documentos/${id(documentoId)}/revisar`, "POST", { resultado, ...(observacion ? { observacion } : {}) })
export const solicitarCorreccion = (postulacionId: string, documentoIds: string[], motivo: string) =>
  enviarApi<Resp>(`/postulaciones/${id(postulacionId)}/solicitar-correccion`, "POST", { documentoIds, motivo })
export const validarPostulacion = (postulacionId: string) => enviarApi<Resp>(`/postulaciones/${id(postulacionId)}/validar`, "POST")
export const noAdmitirPostulacion = (postulacionId: string, motivo: string) =>
  enviarApi<Resp>(`/postulaciones/${id(postulacionId)}/no-admitir`, "POST", { motivo })
