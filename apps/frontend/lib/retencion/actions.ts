"use server"

import { revalidatePath } from "next/cache"
import { leerSesion } from "@/lib/auth/session"
import { modoAuth } from "@/lib/auth/constants"
import { guardarRetencion } from "@/lib/retencion/api"
import { CLAVES_PLAZO, type Plazos } from "@/lib/retencion/tipos"

export type ResultadoRetencion = { ok: true } | { ok: false; error: string; mensaje: string }

const SIN_PERMISO: ResultadoRetencion = { ok: false, error: "no-autorizado", mensaje: "Tu sesión no tiene permiso para esta operación." }

/** Solo el rol activo administrador en modo backend (experiencia de usuario; el backend vuelve a exigirlo). */
async function esAdmin(): Promise<boolean> {
  if (modoAuth() !== "backend") return false
  return (await leerSesion())?.rolActivo === "admin"
}

/**
 * Guarda la configuración con la versión leída. El plazo debe ser `null` (conservar) o un entero; el backend valida los
 * rangos (400 `plazos-invalidos`) y la versión (409 `version-obsoleta`).
 */
export async function guardarRetencionAction(version: unknown, aplicar: unknown, plazos: unknown): Promise<ResultadoRetencion> {
  if (!(await esAdmin())) return SIN_PERMISO
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return { ok: false, error: "version-invalida", mensaje: "Recarga la página para ver la versión actual." }
  if (typeof aplicar !== "boolean") return { ok: false, error: "validacion", mensaje: "Indica si la retención se aplica." }
  const o = plazos && typeof plazos === "object" ? (plazos as Record<string, unknown>) : null
  if (!o) return { ok: false, error: "validacion", mensaje: "Los plazos no son válidos." }
  const limpios = {} as Plazos
  for (const c of CLAVES_PLAZO) {
    const v = o[c]
    if (v !== null && (typeof v !== "number" || !Number.isInteger(v))) return { ok: false, error: "validacion", mensaje: "Cada plazo debe ser un número entero o «Conservar (sin plazo)»." }
    limpios[c] = v as number | null
  }
  const r = await guardarRetencion(version, aplicar, limpios)
  if (!r.ok) return { ok: false, error: r.error, mensaje: r.mensaje }
  revalidatePath("/configuracion/retencion")
  return { ok: true }
}
