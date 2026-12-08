import { unstable_cache } from "next/cache"
import { urlBackend } from "@/lib/auth/constants"
import { aConfiguracionPublica, CONFIGURACION_PREDETERMINADA, type ConfiguracionPublica } from "@/lib/institucion/tipos"

/** Etiqueta de la caché de Next; las acciones de guardado la invalidan con `updateTag` (D-369). */
export const ETIQUETA_INSTITUCION = "configuracion-institucional"

/**
 * Lectura del endpoint PÚBLICO del backend: sin cookies ni cabeceras de sesión, para que el resultado sea igual para todos
 * y se pueda cachear. Lanza si falla: `unstable_cache` no guarda las excepciones, así que un error no queda en la caché.
 */
export async function leerConfiguracionDelBackend(base: string): Promise<ConfiguracionPublica> {
  const r = await fetch(`${base}/institucion`, { signal: AbortSignal.timeout(1500), headers: { accept: "application/json" } })
  if (!r.ok) throw new Error(`La configuración institucional respondió ${r.status}.`)
  const datos = aConfiguracionPublica(await r.json())
  if (!datos) throw new Error("La configuración institucional no tiene el formato esperado.")
  return datos
}

/** Respaldo en memoria del proceso tras un fallo (no usa `unstable_cache`, que no debe guardar errores). */
const ESPERA_TRAS_FALLO_MS = 10_000
let fallaHasta = 0

const cacheada = unstable_cache(async (base: string) => leerConfiguracionDelBackend(base), [ETIQUETA_INSTITUCION], { tags: [ETIQUETA_INSTITUCION], revalidate: 300 })

/**
 * Marca institucional para el login, el catálogo, el menú y el título (§3.1). Sin backend (modo demostración) o si falla,
 * devuelve los valores predeterminados de `lib/config/institucion.ts`: la interfaz nunca se queda sin nombre.
 */
export async function obtenerConfiguracionPublica(): Promise<ConfiguracionPublica> {
  const base = urlBackend()
  if (!base) return CONFIGURACION_PREDETERMINADA
  // Tras un fallo se usan los valores predeterminados unos segundos, para no esperar el tiempo límite en cada render.
  if (Date.now() < fallaHasta) return CONFIGURACION_PREDETERMINADA
  try {
    return await cacheada(base)
  } catch {
    fallaHasta = Date.now() + ESPERA_TRAS_FALLO_MS
    return CONFIGURACION_PREDETERMINADA
  }
}
