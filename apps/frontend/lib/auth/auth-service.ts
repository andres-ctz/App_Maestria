import { iniciarSesionBackend, type ContextoCliente, type ErrorBackend } from "@/lib/auth/backend"
import { demoHabilitado, modoAuth, type ModoAuth } from "@/lib/auth/constants"
import { usuarios } from "@/lib/mock-data"
import type { Usuario } from "@/lib/types"

/**
 * Contrato de autenticación. Las pantallas no saben qué proveedor hay detrás:
 * - `backend`: la API real (AUTH_BACKEND_URL). Valida la contraseña con Argon2id y devuelve un token de sesión.
 * - `demo`: solo en desarrollo y sin backend configurado. No valida contraseñas.
 * - `no-disponible`: producción sin backend ni AUTH_DEMO.
 */
export type ErrorInicioSesion = ErrorBackend

/** `token` solo existe en el modo backend: es el token opaco de la sesión del servidor. */
export type ResultadoInicioSesion = { ok: true; cuenta: Usuario; token?: string } | { ok: false; error: ErrorInicioSesion }

export interface AuthService {
  readonly modo: ModoAuth
  iniciarSesion(entrada: { email: string; contrasena?: string }, cliente?: ContextoCliente): Promise<ResultadoInicioSesion>
}

const authBackend: AuthService = {
  modo: "backend",
  async iniciarSesion({ email, contrasena }, cliente) {
    if (!contrasena) return { ok: false, error: "credenciales" }
    return iniciarSesionBackend(email.trim(), contrasena, cliente)
  },
}

/** Proveedor de demostración: identifica la cuenta por correo y NO valida contraseñas. */
const authDemo: AuthService = {
  modo: "demo",
  async iniciarSesion({ email }) {
    const cuenta = usuarios.find((u) => u.email.toLowerCase() === email.trim().toLowerCase())
    if (!cuenta) return { ok: false, error: "credenciales" }
    if (cuenta.estado !== "activo") return { ok: false, error: "desactivada" }
    return { ok: true, cuenta }
  },
}

const authNoDisponible: AuthService = {
  modo: "no-disponible",
  async iniciarSesion() {
    return { ok: false, error: "no-disponible" }
  },
}

export function obtenerAuthService(): AuthService {
  const modo = modoAuth()
  if (modo === "backend") return authBackend
  return modo === "demo" ? authDemo : authNoDisponible
}

/**
 * Cuentas de demostración disponibles para cambiar de cuenta durante las pruebas locales.
 * Fuera del modo demostración devuelve una lista vacía: nunca debe ser una función pública.
 */
export function listarCuentasDemo(): Usuario[] {
  return demoHabilitado() ? usuarios : []
}

export const mensajesError: Record<ErrorInicioSesion, string> = {
  credenciales: "El correo o la contraseña no son correctos.",
  desactivada: "Esta cuenta está desactivada. Contacta al administrador.",
  "correo-no-verificado": "Debes verificar tu correo electrónico antes de iniciar sesión.",
  "demasiados-intentos": "Demasiados intentos. Espera un minuto y vuelve a intentarlo.",
  "no-disponible": "El servicio de autenticación no está disponible en este momento.",
}
