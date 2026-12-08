import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import type {
  CambioAsignacion,
  DatosFacultad,
  DatosPeriodo,
  DatosPrograma,
  EstadoCatalogo,
  Facultad,
  Periodo,
  Programa,
  Recurso,
} from "@/lib/institucional/tipos"

export * from "@/lib/institucional/tipos"

/** Tipos y llamadas de facultades, programas y períodos (§4) y de coordinadores de programa (§2.4). */

export interface Filtros {
  estado?: EstadoCatalogo
  busqueda?: string
  facultadId?: string
}

function consulta(filtros: Filtros): string {
  const p = new URLSearchParams()
  if (filtros.estado) p.set("estado", filtros.estado)
  if (filtros.busqueda?.trim()) p.set("busqueda", filtros.busqueda.trim())
  if (filtros.facultadId) p.set("facultadId", filtros.facultadId)
  return p.size ? `?${p}` : ""
}

const id = encodeURIComponent

export const listarFacultades = (f: Filtros = {}) => llamarApi<Facultad[]>(`/facultades${consulta(f)}`)
export const listarProgramas = (f: Filtros = {}) => llamarApi<Programa[]>(`/programas${consulta(f)}`)
export const listarPeriodos = (f: Filtros = {}) => llamarApi<Periodo[]>(`/periodos${consulta(f)}`)

export const guardarFacultad = (datos: DatosFacultad, facultadId?: string): Promise<ResultadoApi<unknown>> =>
  facultadId ? enviarApi(`/facultades/${id(facultadId)}`, "PUT", datos) : enviarApi("/facultades", "POST", datos)
export const guardarPrograma = (datos: DatosPrograma, programaId?: string): Promise<ResultadoApi<unknown>> =>
  programaId ? enviarApi(`/programas/${id(programaId)}`, "PUT", datos) : enviarApi("/programas", "POST", datos)
export const guardarPeriodo = (datos: DatosPeriodo, periodoId?: string): Promise<ResultadoApi<unknown>> =>
  periodoId ? enviarApi(`/periodos/${id(periodoId)}`, "PUT", datos) : enviarApi("/periodos", "POST", datos)

export const cambiarEstado = (recurso: Recurso, recursoId: string, estado: EstadoCatalogo, motivo?: string) =>
  enviarApi(`/${recurso}/${id(recursoId)}/${estado === "activo" ? "activar" : "desactivar"}`, "POST", motivo ? { motivo } : {})

export const asociarPeriodo = (programaId: string, periodoId: string) =>
  enviarApi(`/programas/${id(programaId)}/periodos/${id(periodoId)}`, "POST")
export const quitarPeriodo = (programaId: string, periodoId: string) =>
  enviarApi(`/programas/${id(programaId)}/periodos/${id(periodoId)}/quitar`, "POST")
export const asignarCoordinador = (programaId: string, coordinadorId: string, motivo?: string) =>
  enviarApi(`/programas/${id(programaId)}/coordinadores`, "POST", { coordinadorId, ...(motivo ? { motivo } : {}) })
/** Reasignación (D-429): finaliza la asignación vigente y crea la nueva en una sola operación. */
export const reasignarCoordinador = (asignacionId: string, coordinadorId: string, motivo?: string) =>
  enviarApi(`/asignaciones-coordinador/${id(asignacionId)}/reasignar`, "POST", { coordinadorId, ...(motivo ? { motivo } : {}) })
export const cambiarAsignacion = (asignacionId: string, cambio: CambioAsignacion, motivo: string) =>
  enviarApi(`/asignaciones-coordinador/${id(asignacionId)}/${cambio}`, "POST", { motivo })
