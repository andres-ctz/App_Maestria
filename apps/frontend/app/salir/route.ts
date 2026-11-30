import { NextResponse, type NextRequest } from "next/server"
import { COOKIE_ROL, COOKIE_SESION, COOKIE_SESION_BACKEND } from "@/lib/auth/constants"

/**
 * Limpia una sesión inválida o caducada y vuelve al inicio de sesión. No llama al backend: se llega
 * aquí cuando la API ya rechazó la sesión. El cierre voluntario usa `cerrarSesionAction`, que sí la revoca.
 */
export function GET(request: NextRequest) {
  const respuesta = NextResponse.redirect(new URL("/login", request.url))
  respuesta.cookies.delete(COOKIE_SESION)
  respuesta.cookies.delete(COOKIE_SESION_BACKEND)
  respuesta.cookies.delete(COOKIE_ROL)
  return respuesta
}
