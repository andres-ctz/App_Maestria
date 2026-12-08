import { llamarApi, enviarApi, type ResultadoApi } from "@/lib/api/servidor"
import {
  aConfiguracionAdministracion,
  aConfiguracionInicial,
  cuerpoDatos,
  type ConfiguracionAdministracion,
  type ConfiguracionInicialApi,
  type DatosFormulario,
} from "@/lib/institucion/tipos"
import type { ColoresInstitucion } from "@/lib/institucion/tema"

export * from "@/lib/institucion/tipos"

/** Llamadas de administración (§3, §18). Solo servidor: llevan la sesión; el backend exige el rol administrador. */

const invalida = { ok: false, estado: 502, error: "respuesta-invalida", mensaje: "La respuesta del servidor no es válida." } as const

export async function obtenerConfiguracionAdministracion(): Promise<ResultadoApi<ConfiguracionAdministracion>> {
  const r = await llamarApi<unknown>("/administracion/institucion")
  if (!r.ok) return r
  const v = aConfiguracionAdministracion(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

export async function guardarDatosInstitucion(version: number, datos: DatosFormulario): Promise<ResultadoApi<ConfiguracionAdministracion>> {
  const r = await enviarApi<unknown>("/administracion/institucion/datos", "PUT", cuerpoDatos(version, datos))
  if (!r.ok) return r
  const v = aConfiguracionAdministracion(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

export async function guardarColoresInstitucion(version: number, colores: ColoresInstitucion): Promise<ResultadoApi<ConfiguracionAdministracion>> {
  const r = await enviarApi<unknown>("/administracion/institucion/colores", "PUT", { version, colorPrincipal: colores.principal, colorAcento: colores.acento })
  if (!r.ok) return r
  const v = aConfiguracionAdministracion(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

export async function retirarLogotipoInstitucion(version: number): Promise<ResultadoApi<ConfiguracionAdministracion>> {
  const r = await llamarApi<unknown>(`/administracion/institucion/logotipo?version=${encodeURIComponent(String(Math.trunc(version)))}`, { method: "DELETE" })
  if (!r.ok) return r
  const v = aConfiguracionAdministracion(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

export async function obtenerConfiguracionInicial(): Promise<ResultadoApi<ConfiguracionInicialApi>> {
  const r = await llamarApi<unknown>("/administracion/configuracion-inicial")
  if (!r.ok) return r
  const v = aConfiguracionInicial(r.datos)
  return v ? { ok: true, datos: v } : invalida
}
