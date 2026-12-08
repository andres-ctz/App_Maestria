"use server"

import { revalidatePath } from "next/cache"
import { modoAuth } from "@/lib/auth/constants"
import { leerSesion } from "@/lib/auth/session"
import { actualizarContacto, crearContacto, guardarPerfil, idContactoValido, quitarContacto, validarContacto, validarPerfil, type DatosContacto, type DatosPerfil } from "@/lib/perfil/api"

export type ResultadoPerfil = { ok: true } | { ok: false; mensaje: string }

const SIN_PERMISO: ResultadoPerfil = { ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." }

/** Solo con sesión del backend (en modo demostración no hay perfil que guardar). El backend toma a la persona de la sesión. */
async function haySesionBackend(): Promise<boolean> {
  if (modoAuth() !== "backend") return false
  return (await leerSesion()) !== null
}

const texto = (x: unknown) => (typeof x === "string" ? x : "")
const datosPerfil = (d: DatosPerfil): DatosPerfil => ({ telefono: texto(d?.telefono), fechaNacimiento: texto(d?.fechaNacimiento), direccion: texto(d?.direccion) })
const datosContacto = (d: DatosContacto): DatosContacto => ({ nombre: texto(d?.nombre), parentesco: texto(d?.parentesco), telefono: texto(d?.telefono), correo: texto(d?.correo) })

function terminar(r: { ok: true } | { ok: false; mensaje: string }): ResultadoPerfil {
  if (!r.ok) return { ok: false, mensaje: r.mensaje }
  revalidatePath("/perfil")
  return { ok: true }
}

export async function guardarPerfilAction(entrada: DatosPerfil): Promise<ResultadoPerfil> {
  if (!(await haySesionBackend())) return SIN_PERMISO
  const d = datosPerfil(entrada)
  const primero = Object.values(validarPerfil(d))[0]
  if (primero) return { ok: false, mensaje: primero }
  return terminar(await guardarPerfil(d))
}

export async function guardarContactoAction(contactoId: string | null, entrada: DatosContacto): Promise<ResultadoPerfil> {
  if (!(await haySesionBackend())) return SIN_PERMISO
  if (contactoId !== null && !idContactoValido(contactoId)) return { ok: false, mensaje: "El contacto no es válido. Recarga la página." }
  const d = datosContacto(entrada)
  const primero = Object.values(validarContacto(d))[0]
  if (primero) return { ok: false, mensaje: primero }
  return terminar(contactoId ? await actualizarContacto(contactoId, d) : await crearContacto(d))
}

export async function quitarContactoAction(contactoId: string): Promise<ResultadoPerfil> {
  if (!(await haySesionBackend())) return SIN_PERMISO
  if (!idContactoValido(contactoId)) return { ok: false, mensaje: "El contacto no es válido. Recarga la página." }
  return terminar(await quitarContacto(contactoId))
}
