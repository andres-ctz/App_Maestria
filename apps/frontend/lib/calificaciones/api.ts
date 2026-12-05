import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import { aHistorialCierres, aLoteCierres, aLotePublicaciones, aMisCalificaciones, aPlantilla, aPlantillas, aVistaCalculo, aVistaPlan, type CuerpoEditarPonderacion, type CuerpoPonderar, type CuerpoPlantilla, type PlantillaApi, type PlantillasApi, type VistaPlanApi } from "@/lib/calificaciones/tipos"

export * from "@/lib/calificaciones/tipos"

/** Llamadas de las plantillas institucionales de calificación (§12.1). Solo servidor: llevan la sesión del usuario. */

const id = encodeURIComponent
const BASE = "/admin/plantillas-calificacion"

async function conAdaptador<T, U>(r: Promise<ResultadoApi<T>>, adaptar: (d: T) => U): Promise<ResultadoApi<U>> {
  const x = await r
  return x.ok ? { ok: true, datos: adaptar(x.datos) } : x
}
const adaptarUna = (d: unknown): { plantilla: PlantillaApi } => ({ plantilla: aPlantilla((d as { plantilla?: unknown } | null)?.plantilla) })

export const listarPlantillas = () => conAdaptador(llamarApi<unknown>(BASE), (d): PlantillasApi => aPlantillas(d))
export const crearPlantilla = (datos: CuerpoPlantilla) => conAdaptador(enviarApi<unknown>(BASE, "POST", datos), adaptarUna)
/** Edita REEMPLAZANDO: se envían siempre el nombre y todas las categorías. */
export const editarPlantilla = (plantillaId: string, datos: CuerpoPlantilla) => conAdaptador(enviarApi<unknown>(`${BASE}/${id(plantillaId)}`, "PUT", datos), adaptarUna)
export const activarPlantilla = (plantillaId: string) => conAdaptador(enviarApi<unknown>(`${BASE}/${id(plantillaId)}/activar`, "POST", {}), adaptarUna)
export const desactivarPlantilla = (plantillaId: string) => conAdaptador(enviarApi<unknown>(`${BASE}/${id(plantillaId)}/desactivar`, "POST", {}), adaptarUna)

// ------------------------------------------------------------------ plan de calificación y ponderaciones (§12.2)
/** La escritura devuelve la Vista y, salvo al asignar la plantilla, el id de la ponderación. */
const adaptarVista = (d: unknown): VistaPlanApi => aVistaPlan(d)
export const verPlanDeTutor = (asignaturaId: string) => conAdaptador(llamarApi<unknown>(`/tutor/asignaturas/${id(asignaturaId)}/plan`), adaptarVista)
export const verPlanDeAdmin = (asignaturaId: string) => conAdaptador(llamarApi<unknown>(`/admin/asignaturas/${id(asignaturaId)}/plan`), adaptarVista)
export const asignarPlantillaTutor = (asignaturaId: string, plantillaId: string) => enviarApi<unknown>(`/tutor/asignaturas/${id(asignaturaId)}/plan`, "PUT", { plantillaId })
export const asignarPlantillaAdmin = (asignaturaId: string, plantillaId: string) => enviarApi<unknown>(`/admin/asignaturas/${id(asignaturaId)}/plan`, "PUT", { plantillaId })
export const ponderarElemento = (asignaturaId: string, datos: CuerpoPonderar) => enviarApi<unknown>(`/tutor/asignaturas/${id(asignaturaId)}/ponderaciones`, "POST", datos)
export const editarPonderacion = (ponderacionId: string, datos: CuerpoEditarPonderacion) => enviarApi<unknown>(`/tutor/ponderaciones/${id(ponderacionId)}`, "PUT", datos)
export const retirarPonderacion = (ponderacionId: string, motivo?: string) => enviarApi<unknown>(`/tutor/ponderaciones/${id(ponderacionId)}/retirar`, "POST", motivo ? { motivo } : {})

// ------------------------------------------------------------------ cálculo provisional (§12.3, §12.4, §12.9): solo lectura
export const verCalculoDeTutor = (asignaturaId: string) => conAdaptador(llamarApi<unknown>(`/tutor/asignaturas/${id(asignaturaId)}/calificaciones`), aVistaCalculo)
export const verCalculoDeAdmin = (asignaturaId: string) => conAdaptador(llamarApi<unknown>(`/admin/asignaturas/${id(asignaturaId)}/calificaciones`), aVistaCalculo)

// ------------------------------------------------------------------ cierres (§12.5, §12.7): cerrar y reabrir solo el administrador
export const verCierresDeAdmin = (asignaturaId: string) => conAdaptador(llamarApi<unknown>(`/admin/asignaturas/${id(asignaturaId)}/cierres`), aHistorialCierres)
export const verCierresDeTutor = (asignaturaId: string) => conAdaptador(llamarApi<unknown>(`/tutor/asignaturas/${id(asignaturaId)}/cierres`), aHistorialCierres)
export const cerrarAsignatura = (asignaturaId: string) => enviarApi<unknown>(`/admin/asignaturas/${id(asignaturaId)}/cierres`, "POST", {})
export const cerrarCurso = (cursoId: string) => conAdaptador(enviarApi<unknown>(`/admin/cursos/${id(cursoId)}/cierres`, "POST", {}), aLoteCierres)
export const reabrirCierre = (cierreId: string, datos: { motivo: string }) => enviarApi<unknown>(`/admin/cierres/${id(cierreId)}/reabrir`, "POST", datos)

// ------------------------------------------------------------------ publicación (§12.6): solo el administrador; el estudiante consulta lo publicado
export const publicarCierre = (cierreId: string) => enviarApi<unknown>(`/admin/cierres/${id(cierreId)}/publicar`, "POST", {})
export const publicarCurso = (cursoId: string) => conAdaptador(enviarApi<unknown>(`/admin/cursos/${id(cursoId)}/publicaciones`, "POST", {}), aLotePublicaciones)
export const listarMisCalificaciones = () => conAdaptador(llamarApi<unknown>("/mi-curso/calificaciones"), aMisCalificaciones)
