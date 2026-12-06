import { cache } from "react"
import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import { aDetalleSeguimiento, aListaSeguimiento, aMiSeguimiento, aPaginaSeguimiento, aResumenGestion, consultaFiltros, type CursoMiSeguimientoApi, type DetalleSeguimientoApi, type FiltrosGestion, type FiltrosTutor, type FilaSeguimientoApi, type PaginaSeguimientoApi, type ResumenGestionApi } from "@/lib/seguimiento/tipos"

export * from "@/lib/seguimiento/tipos"

/** Llamadas del seguimiento académico (§13.1). Solo servidor: llevan la sesión del usuario. */

const id = encodeURIComponent

async function conAdaptador<T, U>(r: Promise<ResultadoApi<T>>, adaptar: (d: T) => U): Promise<ResultadoApi<U>> {
  const x = await r
  return x.ok ? { ok: true, datos: adaptar(x.datos) } : x
}
/** Una respuesta sin la forma esperada se informa como error, no como pantalla rota. */
async function detalle(r: Promise<ResultadoApi<unknown>>): Promise<ResultadoApi<DetalleSeguimientoApi>> {
  const x = await r
  if (!x.ok) return x
  const v = aDetalleSeguimiento(x.datos)
  return v ? { ok: true, datos: v } : { ok: false, estado: 502, error: "respuesta-invalida", mensaje: "La respuesta del servidor no es válida." }
}

// ------------------------------------------------------------------ tutor
const TUTOR = "/tutor/seguimiento"
export const listarSeguimientoTutor = (f: FiltrosTutor = {}): Promise<ResultadoApi<FilaSeguimientoApi[]>> => conAdaptador(llamarApi<unknown>(`${TUTOR}/estudiantes${consultaFiltros(f)}`), aListaSeguimiento)
export const verSeguimientoTutor = (matriculaId: string) => detalle(llamarApi<unknown>(`${TUTOR}/matriculas/${id(matriculaId)}`))
export const crearRegistro = (matriculaId: string, cuerpo: unknown) => enviarApi<unknown>(`${TUTOR}/matriculas/${id(matriculaId)}/registros`, "POST", cuerpo)
export const crearCompromiso = (matriculaId: string, cuerpo: unknown) => enviarApi<unknown>(`${TUTOR}/matriculas/${id(matriculaId)}/compromisos`, "POST", cuerpo)
export const cambiarEstadoCompromiso = (compromisoId: string, cuerpo: unknown) => enviarApi<unknown>(`${TUTOR}/compromisos/${id(compromisoId)}/estado`, "POST", cuerpo)
export const anularRegistro = (registroId: string, cuerpo: unknown) => enviarApi<unknown>(`${TUTOR}/registros/${id(registroId)}/anular`, "POST", cuerpo)

/** Id de la cuenta en el backend: el de la sesión del frontend puede ser el de una cuenta de demostración. */
export const idUsuarioBackend = cache(async (): Promise<string | null> => {
  const r = await llamarApi<{ usuario?: { id?: unknown } }>("/auth/sesion")
  return r.ok && typeof r.datos?.usuario?.id === "string" ? r.datos.usuario.id : null
})

// ------------------------------------------------------------------ gestión (solo lectura, D-278)
const GESTION = "/gestion/seguimiento"
export const listarSeguimientoGestion = (f: FiltrosGestion = {}): Promise<ResultadoApi<PaginaSeguimientoApi>> => conAdaptador(llamarApi<unknown>(`${GESTION}/estudiantes${consultaFiltros(f)}`), aPaginaSeguimiento)
export const verSeguimientoGestion = (matriculaId: string) => detalle(llamarApi<unknown>(`${GESTION}/matriculas/${id(matriculaId)}`))

/** Conteos del panel de gestión (admin todo; coordinador sus programas). */
export async function resumenSeguimientoGestion(): Promise<ResultadoApi<ResumenGestionApi>> {
  const x = await llamarApi<unknown>(`${GESTION}/resumen`)
  if (!x.ok) return x
  const v = aResumenGestion(x.datos)
  return v ? { ok: true, datos: v } : { ok: false, estado: 502, error: "respuesta-invalida", mensaje: "La respuesta del servidor no es válida." }
}

// ------------------------------------------------------------------ estudiante
export const listarMiSeguimiento = (): Promise<ResultadoApi<CursoMiSeguimientoApi[]>> => conAdaptador(llamarApi<unknown>("/mi-seguimiento"), aMiSeguimiento)
