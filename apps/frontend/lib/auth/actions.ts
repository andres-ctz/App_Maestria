"use server"

import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"
import { destinoSeguro, rutaInicial } from "@/lib/access"
import { cerrarSesionBackend } from "@/lib/auth/backend"
import { listarCuentasDemo, mensajesError, obtenerAuthService } from "@/lib/auth/auth-service"
import { COOKIE_ROL, COOKIE_SESION, COOKIE_SESION_BACKEND, demoHabilitado, modoAuth } from "@/lib/auth/constants"
import { rolInicial, serializarSesion } from "@/lib/auth/sesion"
import { leerSesion } from "@/lib/auth/session"
import type { Role } from "@/lib/types"

export interface EstadoLogin {
  error?: string
  /** Código del error, para ofrecer la acción adecuada (por ejemplo, reenviar la verificación del correo). */
  codigo?: string
}

/**
 * Cookies httpOnly y SameSite=Lax. Secure cuando la conexión es HTTPS o en producción (salvo la
 * compilación local de demostración sobre http con AUTH_DEMO=true).
 */
async function opcionesCookie() {
  const encabezados = await headers()
  const https = encabezados.get("x-forwarded-proto") === "https"
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: https || (process.env.NODE_ENV === "production" && !demoHabilitado()),
  }
}

/** IP y navegador de quien inicia sesión, para el límite de intentos y el registro de sesiones del backend. */
async function contextoCliente() {
  const encabezados = await headers()
  const ip = encabezados.get("x-forwarded-for")?.split(",")[0]?.trim() || encabezados.get("x-real-ip")
  return { ip, agenteUsuario: encabezados.get("user-agent") }
}

async function borrarCookiesSesion() {
  const almacen = await cookies()
  almacen.delete(COOKIE_SESION)
  almacen.delete(COOKIE_SESION_BACKEND)
  almacen.delete(COOKIE_ROL)
}

export async function iniciarSesionAction(_previo: EstadoLogin, datos: FormData): Promise<EstadoLogin> {
  const email = String(datos.get("email") ?? "")
  const contrasena = String(datos.get("contrasena") ?? "")
  const siguiente = String(datos.get("next") ?? "")

  if (!email.trim()) return { error: "Escribe tu correo electrónico." }
  if (modoAuth() === "backend" && !contrasena) return { error: "Escribe tu contraseña." }

  const resultado = await obtenerAuthService().iniciarSesion({ email, contrasena }, await contextoCliente())
  if (!resultado.ok) return { error: mensajesError[resultado.error], codigo: resultado.error }

  const { cuenta } = resultado
  const rol = rolInicial(cuenta)
  const almacen = await cookies()
  const opciones = await opcionesCookie()
  if (resultado.token) {
    // Modo backend: la cookie guarda el token opaco; la validación real la hace la API en cada petición.
    almacen.delete(COOKIE_SESION)
    almacen.set(COOKIE_SESION_BACKEND, resultado.token, opciones)
    almacen.set(COOKIE_ROL, rol, opciones)
  } else {
    almacen.set(COOKIE_SESION, serializarSesion(cuenta.id, rol), opciones)
  }
  redirect(destinoSeguro(siguiente, rol, cuenta) ?? rutaInicial(rol, cuenta))
}

/**
 * Cambia de CUENTA durante las pruebas locales (no confundir con cambiar de rol).
 * Solo funciona en modo demostración y solo con cuentas activas; fuera de él no hace nada.
 */
export async function cambiarCuentaDemoAction(cuentaId: string): Promise<void> {
  if (!demoHabilitado()) redirect("/login")
  const cuenta = listarCuentasDemo().find((u) => u.id === cuentaId && u.estado === "activo")
  if (!cuenta) redirect("/login")
  const rol = rolInicial(cuenta)
  const almacen = await cookies()
  almacen.set(COOKIE_SESION, serializarSesion(cuenta.id, rol), await opcionesCookie())
  redirect(rutaInicial(rol, cuenta))
}

/** Cambia de ROL dentro de la misma cuenta. Solo permite un rol que la cuenta ya tiene. */
export async function cambiarRolAction(rol: Role): Promise<void> {
  const sesion = await leerSesion()
  if (!sesion || !sesion.cuenta.roles.includes(rol)) redirect("/login")
  const almacen = await cookies()
  if (modoAuth() === "backend") {
    almacen.set(COOKIE_ROL, rol, await opcionesCookie())
  } else {
    almacen.set(COOKIE_SESION, serializarSesion(sesion.cuenta.id, rol), await opcionesCookie())
  }
  redirect(rutaInicial(rol, sesion.cuenta))
}

export async function cerrarSesionAction(): Promise<void> {
  const almacen = await cookies()
  await cerrarSesionBackend(almacen.get(COOKIE_SESION_BACKEND)?.value)
  await borrarCookiesSesion()
  redirect("/login")
}
