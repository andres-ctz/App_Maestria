import { llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import { aContador, aPaginaNotificaciones, TAMANO_PAGINA, type PaginaNotificacionesApi } from "@/lib/notificaciones/tipos"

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
