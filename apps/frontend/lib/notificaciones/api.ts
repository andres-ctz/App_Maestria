import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import {
  aConfiguracion,
  aContador,
  aPaginaHistorial,
  aPaginaNotificaciones,
  aPreferencias,
  consultaHistorialApi,
  cuerpoConfiguracion,
  TAMANO_PAGINA,
  type ConfiguracionCategoriaApi,
  type FiltroHistorial,
  type PaginaHistorialApi,
  type PaginaNotificacionesApi,
  type PreferenciaApi,
} from "@/lib/notificaciones/tipos"

export * from "@/lib/notificaciones/tipos"

/** Llamadas de la bandeja de la persona (§14, D-290…D-305). Solo servidor: llevan su sesión. */

const invalida = { ok: false, estado: 502, error: "respuesta-invalida", mensaje: "La respuesta del servidor no es válida." } as const

export async function listarNotificaciones(f: { soloNoLeidas?: boolean; pagina?: number; tamano?: number } = {}): Promise<ResultadoApi<PaginaNotificacionesApi>> {
  const p = new URLSearchParams({ soloNoLeidas: f.soloNoLeidas ? "true" : "false", pagina: String(f.pagina ?? 1), tamano: String(f.tamano ?? TAMANO_PAGINA) })
  const r = await llamarApi<unknown>(`/notificaciones?${p}`)
  if (!r.ok) return r
  const v = aPaginaNotificaciones(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

export async function contarNotificaciones(): Promise<ResultadoApi<number>> {
  const r = await llamarApi<unknown>("/notificaciones/contador")
  if (!r.ok) return r
  const v = aContador(r.datos)
  return v === null ? invalida : { ok: true, datos: v }
}

/** Marca leída y devuelve el enlace tal como lo manda el backend (sin validar: lo valida la acción). */
export async function abrirNotificacion(id: string): Promise<ResultadoApi<{ enlace: unknown }>> {
  const r = await llamarApi<{ enlace?: unknown }>(`/notificaciones/${encodeURIComponent(id)}/abrir`, { method: "POST", body: "{}" })
  return r.ok ? { ok: true, datos: { enlace: r.datos?.enlace ?? null } } : r
}

// ------------------------------------------------------------------ preferencias, configuración e historial (§14.3 a §14.5)
export async function obtenerPreferencias(): Promise<ResultadoApi<PreferenciaApi[]>> {
  const r = await llamarApi<unknown>("/notificaciones/preferencias")
  if (!r.ok) return r
  const v = aPreferencias(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

export async function guardarPreferencias(preferencias: { categoria: string; canal: string; activo: boolean }[]): Promise<ResultadoApi<PreferenciaApi[]>> {
  const r = await enviarApi<unknown>("/notificaciones/preferencias", "PUT", { preferencias })
  if (!r.ok) return r
  const v = aPreferencias(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

export async function obtenerConfiguracion(): Promise<ResultadoApi<ConfiguracionCategoriaApi[]>> {
  const r = await llamarApi<unknown>("/notificaciones/configuracion")
  if (!r.ok) return r
  const v = aConfiguracion(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

export async function guardarConfiguracion(categorias: { categoria: string; activo: boolean }[]): Promise<ResultadoApi<ConfiguracionCategoriaApi[]>> {
  const r = await enviarApi<unknown>("/notificaciones/configuracion", "PUT", cuerpoConfiguracion(categorias))
  if (!r.ok) return r
  const v = aConfiguracion(r.datos)
  return v ? { ok: true, datos: v } : invalida
}

export async function obtenerHistorial(f: FiltroHistorial): Promise<ResultadoApi<PaginaHistorialApi>> {
  const r = await llamarApi<unknown>(`/notificaciones/historial?${consultaHistorialApi(f)}`)
  if (!r.ok) return r
  const v = aPaginaHistorial(r.datos)
  return v ? { ok: true, datos: v } : invalida
}
