"use server"

import { headers } from "next/headers"
import { urlBackend } from "@/lib/auth/constants"

/**
 * Registro público de postulantes y verificación del correo (v0.3 §2.6). Las llamadas salen del
 * servidor de Next; el backend aplica las reglas, envía los correos (Mailpit en desarrollo) y
 * limita los intentos por IP.
 */

export interface EstadoRegistro {
  ok?: boolean
  mensaje?: string
  error?: string
  /** Valores escritos, para no vaciar el formulario si hay un error. Nunca incluye la contraseña. */
  valores?: Record<string, string>
  correo?: string
}

export interface EstadoSimple {
  ok?: boolean
  mensaje?: string
  error?: string
}

const NO_DISPONIBLE = "El servicio no está disponible en este momento. Inténtalo más tarde."

async function llamar(ruta: string, cuerpo: unknown): Promise<{ estado: number; datos: Record<string, unknown> | null }> {
  const base = urlBackend()
  if (!base) return { estado: 503, datos: null }
  const h = await headers()
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")
  try {
    const respuesta = await fetch(`${base}${ruta}`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      headers: { "content-type": "application/json", ...(ip ? { "x-forwarded-for": ip } : {}) },
      body: JSON.stringify(cuerpo),
    })
    return { estado: respuesta.status, datos: (await respuesta.json().catch(() => null)) as Record<string, unknown> | null }
  } catch {
    return { estado: 503, datos: null }
  }
}

function mensajeDe(datos: Record<string, unknown> | null, estado: number): string {
  if (estado === 429) return "Demasiados intentos. Espera un minuto y vuelve a intentarlo."
  if (typeof datos?.mensaje === "string") return datos.mensaje
  if (Array.isArray(datos?.message) && datos.message.length) return String(datos.message[0])
  return NO_DISPONIBLE
}

const CAMPOS = ["tipoIdentificacion", "numeroIdentificacion", "nombres", "apellidos", "correo", "telefono"] as const

export async function registrarAction(_previo: EstadoRegistro, datos: FormData): Promise<EstadoRegistro> {
  const valores = Object.fromEntries(CAMPOS.map((c) => [c, String(datos.get(c) ?? "").trim()]))
  const contrasena = String(datos.get("contrasena") ?? "")
  const confirmacion = String(datos.get("confirmacion") ?? "")

  if (CAMPOS.some((c) => !valores[c])) return { error: "Completa todos los campos.", valores }
  if (contrasena !== confirmacion) return { error: "Las contraseñas no coinciden.", valores }

  const r = await llamar("/auth/registro", { ...valores, contrasena })
  if (r.estado === 202) {
    return { ok: true, mensaje: mensajeDe(r.datos, r.estado), correo: valores.correo }
  }
  return { error: mensajeDe(r.datos, r.estado), valores }
}

export async function verificarCorreoAction(_previo: EstadoSimple, datos: FormData): Promise<EstadoSimple> {
  const token = String(datos.get("token") ?? "")
  if (!token) return { error: "El enlace no es válido. Pide uno nuevo." }
  const r = await llamar("/auth/verificar-correo", { token })
  return r.estado === 200 ? { ok: true, mensaje: mensajeDe(r.datos, r.estado) } : { error: mensajeDe(r.datos, r.estado) }
}

export async function reenviarVerificacionAction(_previo: EstadoSimple, datos: FormData): Promise<EstadoSimple> {
  const correo = String(datos.get("correo") ?? "").trim()
  if (!correo) return { error: "Escribe tu correo electrónico." }
  const r = await llamar("/auth/reenviar-verificacion", { correo })
  return r.estado === 202 ? { ok: true, mensaje: mensajeDe(r.datos, r.estado) } : { error: mensajeDe(r.datos, r.estado) }
}

/** «¿Olvidaste tu contraseña?»: siempre responde lo mismo, exista o no la cuenta. */
export async function recuperarContrasenaAction(_previo: EstadoSimple, datos: FormData): Promise<EstadoSimple> {
  const correo = String(datos.get("correo") ?? "").trim()
  if (!correo) return { error: "Escribe tu correo electrónico." }
  const r = await llamar("/auth/recuperar-contrasena", { correo })
  return r.estado === 202 ? { ok: true, mensaje: mensajeDe(r.datos, r.estado) } : { error: mensajeDe(r.datos, r.estado) }
}

/** Crea la contraseña con un enlace de activación (cuenta institucional) o de recuperación. */
export async function nuevaContrasenaAction(_previo: EstadoSimple, datos: FormData): Promise<EstadoSimple> {
  const token = String(datos.get("token") ?? "")
  const contrasena = String(datos.get("contrasena") ?? "")
  const confirmacion = String(datos.get("confirmacion") ?? "")
  if (!token) return { error: "El enlace no es válido. Pide uno nuevo." }
  if (contrasena !== confirmacion) return { error: "Las contraseñas no coinciden." }
  const r = await llamar("/auth/nueva-contrasena", { token, contrasena })
  return r.estado === 200 ? { ok: true, mensaje: mensajeDe(r.datos, r.estado) } : { error: mensajeDe(r.datos, r.estado) }
}
