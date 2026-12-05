import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import { aPlantilla, aPlantillas, type CuerpoPlantilla, type PlantillaApi, type PlantillasApi } from "@/lib/calificaciones/tipos"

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
