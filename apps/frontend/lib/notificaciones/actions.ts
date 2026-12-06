"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { leerSesion } from "@/lib/auth/session"
import { modoAuth } from "@/lib/auth/constants"
import { abrirNotificacion, contarNotificaciones, enlaceInterno, idValido, listarNotificaciones, TAMANO_PANEL, type NotificacionApi } from "@/lib/notificaciones/api"

export type ResumenCampana = { disponible: false } | { disponible: true; sinLeer: number | null; recientes: NotificacionApi[] | null }

/** Solo con backend y sesión: en modo demostración no hay bandeja (D-290). Cualquier rol, solo lo propio. */
async function habilitada(): Promise<boolean> {
  return modoAuth() === "backend" && (await leerSesion()) !== null
}

/** Acción ligera del sondeo (D-303): solo el contador. Si falla, null: la campana conserva el último valor. */
export async function contadorNotificacionesAction(): Promise<{ sinLeer: number | null }> {
  if (!(await habilitada())) return { sinLeer: null }
  const r = await contarNotificaciones()
  return { sinLeer: r.ok ? r.datos : null }
}

/** Las más recientes para el panel de la campana, al abrirlo. */
export async function recientesNotificacionesAction(): Promise<ResumenCampana> {
  if (!(await habilitada())) return { disponible: false }
  const [c, l] = await Promise.all([contarNotificaciones(), listarNotificaciones({ pagina: 1, tamano: TAMANO_PANEL })])
  return { disponible: true, sinLeer: c.ok ? c.datos : null, recientes: l.ok ? l.datos.notificaciones : null }
}

export type ResultadoAbrir = { ok: false; mensaje: string } | { ok: true }

/**
 * Abrir = marcar leída e ir al enlace. El enlace se valida como ruta interna antes de redirigir;
 * sin enlace válido se queda donde está. El backend solo abre las propias (404 si no).
 */
export async function abrirNotificacionAction(id: unknown): Promise<ResultadoAbrir> {
  if (!idValido(id)) return { ok: false, mensaje: "La notificación no es válida. Actualiza la página." }
  if (!(await habilitada())) return { ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." }
  const r = await abrirNotificacion(id)
  if (!r.ok) return { ok: false, mensaje: r.error === "notificacion-no-encontrada" ? "No se encontró la notificación." : r.mensaje }
  revalidatePath("/notificaciones")
  const destino = enlaceInterno(r.datos.enlace)
  if (destino) redirect(destino)
  return { ok: true }
}
