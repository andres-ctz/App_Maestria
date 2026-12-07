import { llamarApi, enviarApi, type ResultadoApi } from "@/lib/api/servidor"
import { aConfiguracionRetencion, aPrevisualizacion, type ConfiguracionRetencion, type Plazos, type Previsualizacion } from "@/lib/retencion/tipos"

export * from "@/lib/retencion/tipos"

/** Llamadas de la retención (D-400). Solo servidor: llevan la sesión; el backend exige el rol administrador. */

const invalida = { ok: false, estado: 502, error: "respuesta-invalida", mensaje: "La respuesta del servidor no es válida." } as const

export async function obtenerRetencion(): Promise<ResultadoApi<ConfiguracionRetencion>> {
  const r = await llamarApi<unknown>("/retencion")
  if (!r.ok) return r
  const v = aConfiguracionRetencion(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

/** Reemplazo completo con la versión leída: un plazo `null` significa conservar. */
export async function guardarRetencion(version: number, aplicar: boolean, plazos: Plazos): Promise<ResultadoApi<ConfiguracionRetencion>> {
  const r = await enviarApi<unknown>("/retencion", "PUT", { version, aplicar, ...plazos })
  if (!r.ok) return r
  const v = aConfiguracionRetencion(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

/** Qué se borraría hoy con lo guardado (D-413). No modifica nada. */
export async function obtenerPrevisualizacion(): Promise<ResultadoApi<Previsualizacion>> {
  const r = await llamarApi<unknown>("/retencion/previsualizacion")
  if (!r.ok) return r
  const v = aPrevisualizacion(r.datos)
  return v ? { ok: true, datos: v } : invalida
}
