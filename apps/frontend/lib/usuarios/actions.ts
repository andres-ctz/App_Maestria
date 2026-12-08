"use server"

import { revalidatePath } from "next/cache"
import { leerSesion } from "@/lib/auth/session"
import type { Role } from "@/lib/types"
import { MOTIVO_MAX, type DiagnosticoAnonimizacion } from "@/lib/usuarios/anonimizacion"
import {
  actualizarRoles,
  contarAsignacionesTutorVigentes,
  anonimizarUsuario,
  crearUsuario,
  desactivarUsuario,
  diagnosticarAnonimizacion,
  reactivarUsuario,
  reenviarActivacion,
  type ResultadoApi,
} from "@/lib/usuarios/api"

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

/** Número de asignaciones de tutor vigentes de la cuenta, o `null` si no se pudo consultar (D-092: la advertencia no bloquea). */
export async function asignacionesTutorVigentesAction(id: string): Promise<number | null> {
  const sesion = await leerSesion()
  if (sesion?.rolActivo !== "admin") return null
  const r = await contarAsignacionesTutorVigentes(id)
  return r.ok && Number.isInteger(r.datos.total) ? r.datos.total : null
}

export async function reactivarUsuarioAction(id: string): Promise<ResultadoAccion> {
  return ejecutar(() => reactivarUsuario(id))
}

export async function reenviarActivacionAction(id: string): Promise<ResultadoAccion> {
  return ejecutar(() => reenviarActivacion(id))
}

export interface EstadoCuentaNueva {
  ok?: boolean
  error?: string
  /** Lo escrito, para no vaciar el formulario si hay un error. */
  valores?: Record<string, string>
  roles?: Role[]
  correo?: string
}

const CAMPOS = ["tipoIdentificacion", "numeroIdentificacion", "nombres", "apellidos", "correo", "telefono"] as const

export async function crearUsuarioAction(_previo: EstadoCuentaNueva, datos: FormData): Promise<EstadoCuentaNueva> {
  const valores = Object.fromEntries(CAMPOS.map((c) => [c, String(datos.get(c) ?? "").trim()]))
  const roles = [...new Set(datos.getAll("roles").map(String))].filter((r): r is Role => ROLES_VALIDOS.includes(r as Role))

  if (CAMPOS.some((c) => !valores[c])) return { error: "Completa todos los campos.", valores, roles }
  if (roles.length === 0) return { error: "Elige al menos un rol.", valores, roles }
  if (valores.tipoIdentificacion !== "cedula" && valores.tipoIdentificacion !== "pasaporte") {
    return { error: "Elige cédula o pasaporte.", valores, roles }
  }

  const r = await ejecutar(() =>
    crearUsuario({ ...valores, tipoIdentificacion: valores.tipoIdentificacion as "cedula" | "pasaporte", roles } as Parameters<
      typeof crearUsuario
    >[0]),
  )
  return r.ok ? { ok: true, correo: valores.correo } : { error: r.mensaje, valores, roles }
}

/** Consulta previa del pedido de eliminación (D-411): solo el administrador; el backend vuelve a exigirlo. */
export async function diagnosticarAnonimizacionAction(id: string): Promise<{ ok: true; datos: DiagnosticoAnonimizacion } | { ok: false; mensaje: string }> {
  const sesion = await leerSesion()
  if (sesion?.rolActivo !== "admin") return { ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." }
  const r = await diagnosticarAnonimizacion(id)
  return r.ok ? { ok: true, datos: r.datos } : { ok: false, mensaje: r.mensaje }
}

/** Anonimiza la cuenta a pedido de la persona. La coincidencia de la identificación la comprueba el backend (400 `confirmacion-incorrecta`). */
export async function anonimizarUsuarioAction(id: string, motivo: unknown, confirmacion: unknown): Promise<ResultadoAccion> {
  if (typeof motivo !== "string" || motivo.trim() === "") return { ok: false, mensaje: "Escribe el motivo del pedido." }
  if (motivo.trim().length > MOTIVO_MAX) return { ok: false, mensaje: `El motivo admite hasta ${MOTIVO_MAX} caracteres.` }
  if (typeof confirmacion !== "string" || confirmacion.trim() === "") return { ok: false, mensaje: "Escribe la identificación de la persona para confirmar." }
  const r = await ejecutar(() => anonimizarUsuario(id, motivo, confirmacion))
  if (r.ok) revalidatePath("/postulaciones")
  return r
}
