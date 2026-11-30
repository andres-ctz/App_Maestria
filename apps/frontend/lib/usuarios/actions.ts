"use server"

import { revalidatePath } from "next/cache"
import { leerSesion } from "@/lib/auth/session"
import type { Role } from "@/lib/types"
import { actualizarRoles, desactivarUsuario, reactivarUsuario, type ResultadoApi } from "@/lib/usuarios/api"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }

const ROLES_VALIDOS: readonly Role[] = ["admin", "coordinador", "tutor", "postulante"]

/**
 * Las acciones vuelven a comprobar la sesión antes de llamar a la API. Es experiencia de usuario:
 * quien decide de verdad es el backend, que exige el rol de administrador y aplica las reglas
 * (cuentas protegidas, cuenta propia, auditoría).
 */
async function ejecutar(operacion: () => Promise<ResultadoApi<unknown>>): Promise<ResultadoAccion> {
  const sesion = await leerSesion()
  if (!sesion || !sesion.cuenta.roles.includes("admin")) {
    return { ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." }
  }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: r.mensaje }
  revalidatePath("/usuarios")
  return { ok: true }
}

export async function actualizarRolesAction(id: string, roles: Role[]): Promise<ResultadoAccion> {
  const limpios = [...new Set(roles)].filter((r) => ROLES_VALIDOS.includes(r))
  if (limpios.length === 0) return { ok: false, mensaje: "La cuenta debe tener al menos un rol." }
  return ejecutar(() => actualizarRoles(id, limpios))
}

export async function desactivarUsuarioAction(id: string, motivo: string): Promise<ResultadoAccion> {
  return ejecutar(() => desactivarUsuario(id, motivo.slice(0, 500)))
}

export async function reactivarUsuarioAction(id: string): Promise<ResultadoAccion> {
  return ejecutar(() => reactivarUsuario(id))
}
