import { enviarApi, llamarApi } from "@/lib/api/servidor"
import type {
  ConvocatoriaApi,
  ConvocatoriaPublica,
  DatosConvocatoria,
  DatosRequisito,
  DatosTipoDocumento,
  TipoDocumento,
  Transicion,
} from "@/lib/convocatorias/tipos"
import type { EstadoCatalogo } from "@/lib/institucional/tipos"

export * from "@/lib/convocatorias/tipos"

/** Llamadas de convocatorias (§5), tipos de documento (D-023) y catálogo público (§5.4). Solo servidor. */

const id = encodeURIComponent

export const listarConvocatorias = () => llamarApi<ConvocatoriaApi[]>("/convocatorias")
export const listarTiposDocumento = (estado?: EstadoCatalogo) =>
  llamarApi<TipoDocumento[]>(`/tipos-documento${estado ? `?estado=${estado}` : ""}`)

export const guardarConvocatoria = (datos: DatosConvocatoria, convocatoriaId?: string) =>
  convocatoriaId ? enviarApi(`/convocatorias/${id(convocatoriaId)}`, "PUT", datos) : enviarApi("/convocatorias", "POST", datos)
export const cambiarEstadoConvocatoria = (convocatoriaId: string, transicion: Transicion, motivo?: string) =>
  enviarApi(`/convocatorias/${id(convocatoriaId)}/${transicion}`, "POST", motivo ? { motivo } : {})
export const duplicarConvocatoria = (convocatoriaId: string) => enviarApi(`/convocatorias/${id(convocatoriaId)}/duplicar`, "POST")

export const agregarRequisito = (convocatoriaId: string, datos: DatosRequisito) =>
  enviarApi(`/convocatorias/${id(convocatoriaId)}/requisitos`, "POST", datos)
export const editarRequisito = (convocatoriaId: string, requisitoId: string, datos: DatosRequisito) =>
  enviarApi(`/convocatorias/${id(convocatoriaId)}/requisitos/${id(requisitoId)}`, "PUT", datos)
export const quitarRequisito = (convocatoriaId: string, requisitoId: string) =>
  enviarApi(`/convocatorias/${id(convocatoriaId)}/requisitos/${id(requisitoId)}/quitar`, "POST")

export const guardarTipoDocumento = (datos: DatosTipoDocumento, tipoId?: string) =>
  tipoId ? enviarApi(`/tipos-documento/${id(tipoId)}`, "PUT", datos) : enviarApi("/tipos-documento", "POST", datos)
export const cambiarEstadoTipoDocumento = (tipoId: string, estado: EstadoCatalogo, motivo?: string) =>
  enviarApi(`/tipos-documento/${id(tipoId)}/${estado === "activo" ? "activar" : "desactivar"}`, "POST", motivo ? { motivo } : {})

export const listarCatalogo = () =>
  llamarApi<{ convocatorias: ConvocatoriaPublica[]; facultades: { id: string; nombre: string }[] }>("/catalogo/convocatorias")
