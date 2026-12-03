import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import {
  aListaSolicitudesPlazo,
  aPlazosDeActividad,
  aResultadoPlazo,
  type DatosSolicitudPlazo,
  type EstadoSolicitudPlazoApi,
  type ListaSolicitudesPlazoApi,
  type PlazosDeActividadApi,
  type ResultadoPlazoApi,
} from "@/lib/actividades/plazos"

/** Llamadas de extensiones y reaperturas (§10.4–§10.5). Solo servidor: llevan la sesión del usuario. */

const id = encodeURIComponent

async function conAdaptador<T, U>(r: Promise<ResultadoApi<T>>, adaptar: (d: T) => U): Promise<ResultadoApi<U>> {
  const x = await r
  return x.ok ? { ok: true, datos: adaptar(x.datos) } : x
}

/** Plazos de una actividad: el tutor usa su prefijo; el administrador y el coordinador, el de gestión. */
export const plazosDeActividad = (actividadId: string, tutor: boolean) =>
  conAdaptador(llamarApi<PlazosDeActividadApi>(`${tutor ? "/tutor" : ""}/actividades/${id(actividadId)}/plazos`), aPlazosDeActividad)

/** Bandeja de gestión; el filtro por estado se aplica en la pantalla, pero el backend también lo admite. */
export const solicitudesPlazo = (estado?: EstadoSolicitudPlazoApi) =>
  conAdaptador(llamarApi<ListaSolicitudesPlazoApi>(`/solicitudes-plazo${estado ? `?estado=${id(estado)}` : ""}`), aListaSolicitudesPlazo)

// ------------------------------------------------------------------ tutor
export const solicitarPlazo = (actividadId: string, datos: DatosSolicitudPlazo) =>
  conAdaptador(enviarApi<ResultadoPlazoApi>(`/tutor/actividades/${id(actividadId)}/solicitudes-plazo`, "POST", datos), aResultadoPlazo)
export const cancelarSolicitudPlazo = (solicitudId: string) =>
  conAdaptador(enviarApi<ResultadoPlazoApi>(`/tutor/solicitudes-plazo/${id(solicitudId)}/cancelar`, "POST", {}), aResultadoPlazo)

// ------------------------------------------------------------------ administrador y coordinador
export const aprobarSolicitudPlazo = (solicitudId: string, motivo?: string) =>
  conAdaptador(enviarApi<ResultadoPlazoApi>(`/solicitudes-plazo/${id(solicitudId)}/aprobar`, "POST", motivo ? { motivo } : {}), aResultadoPlazo)
export const rechazarSolicitudPlazo = (solicitudId: string, motivo: string) =>
  conAdaptador(enviarApi<ResultadoPlazoApi>(`/solicitudes-plazo/${id(solicitudId)}/rechazar`, "POST", { motivo }), aResultadoPlazo)
/** Concesión directa (D-168): nace aprobada. */
export const concederPlazo = (actividadId: string, datos: DatosSolicitudPlazo) =>
  conAdaptador(enviarApi<ResultadoPlazoApi>(`/actividades/${id(actividadId)}/concesiones-plazo`, "POST", datos), aResultadoPlazo)
