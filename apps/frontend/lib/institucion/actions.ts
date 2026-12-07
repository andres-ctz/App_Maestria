"use server"

import { revalidatePath, updateTag } from "next/cache"
import { leerSesion } from "@/lib/auth/session"
import { modoAuth } from "@/lib/auth/constants"
import { guardarDatosInstitucion, retirarLogotipoInstitucion, validarFormulario, type DatosFormulario } from "@/lib/institucion/api"
import { ETIQUETA_INSTITUCION } from "@/lib/institucion/publica"

export type ResultadoInstitucion = { ok: true } | { ok: false; error: string; mensaje: string }

const SIN_PERMISO: ResultadoInstitucion = { ok: false, error: "no-autorizado", mensaje: "Tu sesión no tiene permiso para esta operación." }

/** Solo el rol activo administrador en modo backend (experiencia de usuario; el backend vuelve a exigirlo). */
async function esAdmin(): Promise<boolean> {
  if (modoAuth() !== "backend") return false
  return (await leerSesion())?.rolActivo === "admin"
}

/** La marca se ve «inmediatamente» (D-369): se invalida la caché de la lectura pública y las pantallas de administración. */
function invalidar() {
  updateTag(ETIQUETA_INSTITUCION)
  revalidatePath("/configuracion")
  revalidatePath("/configuracion/inicial")
  revalidatePath("/dashboard")
}

export async function guardarDatosAction(version: unknown, datos: DatosFormulario): Promise<ResultadoInstitucion> {
  if (!(await esAdmin())) return SIN_PERMISO
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return { ok: false, error: "version-invalida", mensaje: "Recarga la página para ver la versión actual." }
  const errores = validarFormulario(datos)
  const primero = Object.values(errores)[0]
  if (primero) return { ok: false, error: "validacion", mensaje: primero }
  const r = await guardarDatosInstitucion(version, datos)
  if (!r.ok) return { ok: false, error: r.error, mensaje: r.mensaje }
  invalidar()
  return { ok: true }
}

export async function retirarLogotipoAction(version: unknown): Promise<ResultadoInstitucion> {
  if (!(await esAdmin())) return SIN_PERMISO
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return { ok: false, error: "version-invalida", mensaje: "Recarga la página para ver la versión actual." }
  const r = await retirarLogotipoInstitucion(version)
  if (!r.ok) return { ok: false, error: r.error, mensaje: r.mensaje }
  invalidar()
  return { ok: true }
}

/** Tras subir un logotipo (la subida va por /subidas, que no puede invalidar la caché): se invalida aquí. */
export async function logotipoSubidoAction(): Promise<ResultadoInstitucion> {
  if (!(await esAdmin())) return SIN_PERMISO
  invalidar()
  return { ok: true }
}
