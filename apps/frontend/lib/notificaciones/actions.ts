"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { leerSesion } from "@/lib/auth/session"
import { modoAuth } from "@/lib/auth/constants"
import {
  abrirNotificacion,
  contarNotificaciones,
  enlaceInterno,
  filtroHistorialDeConsulta,
  guardarConfiguracion,
  guardarPreferencias,
  idValido,
  listarNotificaciones,
  obtenerConfiguracion,
  obtenerHistorial,
  TAMANO_PANEL,
  validarConfiguracion,
  validarPreferencias,
  type ConfiguracionCategoriaApi,
  type NotificacionApi,
  type PaginaHistorialApi,
  type PreferenciaApi,
} from "@/lib/notificaciones/api"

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

// ------------------------------------------------------------------ preferencias, configuración e historial (§14.3 a §14.5)
const SIN_PERMISO = "Tu sesión no tiene permiso para esta operación."
type Resultado<T> = { ok: true; datos: T } | { ok: false; mensaje: string }

/** Solo la administración configura y consulta el historial; el backend vuelve a validarlo (403). */
async function esAdmin(): Promise<boolean> {
  return modoAuth() === "backend" && (await leerSesion())?.rolActivo === "admin"
}

/** Mensajes en claro para los errores conocidos del backend. */
function mensajeError(error: string, mensaje: string): string {
  if (error === "desactivada-por-la-institucion") return "No se guardó nada: una de las categorías fue desactivada por la institución. Actualiza la página para ver el estado actual."
  if (error === "preferencia-no-valida") return "No se guardó nada: alguna preferencia no es válida. Actualiza la página."
  if (error === "categoria-no-valida") return "No se guardó nada: alguna categoría no es válida. Actualiza la página."
  return mensaje
}

/** Preferencias propias: cualquier sesión con backend (§14.4). Solo se envían las filas que la persona puede editar. */
export async function guardarPreferenciasAction(preferencias: unknown): Promise<Resultado<PreferenciaApi[]>> {
  if (!(await habilitada())) return { ok: false, mensaje: SIN_PERMISO }
  const validas = validarPreferencias(preferencias)
  if (!validas) return { ok: false, mensaje: "Las preferencias no son válidas. Actualiza la página." }
  const r = await guardarPreferencias(validas)
  if (!r.ok) return { ok: false, mensaje: mensajeError(r.error, r.mensaje) }
  revalidatePath("/notificaciones")
  return { ok: true, datos: r.datos }
}

export async function configuracionNotificacionesAction(): Promise<Resultado<ConfiguracionCategoriaApi[]>> {
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const r = await obtenerConfiguracion()
  return r.ok ? { ok: true, datos: r.datos } : { ok: false, mensaje: r.mensaje }
}

export async function guardarConfiguracionAction(categorias: unknown): Promise<Resultado<ConfiguracionCategoriaApi[]>> {
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const validas = validarConfiguracion(categorias)
  if (!validas) return { ok: false, mensaje: "La configuración no es válida. Actualiza la página." }
  const r = await guardarConfiguracion(validas)
  if (!r.ok) return { ok: false, mensaje: mensajeError(r.error, r.mensaje) }
  revalidatePath("/notificaciones")
  return { ok: true, datos: r.datos }
}

export async function historialNotificacionesAction(filtro: unknown): Promise<Resultado<PaginaHistorialApi>> {
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const r = await obtenerHistorial(filtroHistorialDeConsulta(filtro && typeof filtro === "object" ? (filtro as Record<string, unknown>) : {}))
  return r.ok ? { ok: true, datos: r.datos } : { ok: false, mensaje: r.mensaje }
}
