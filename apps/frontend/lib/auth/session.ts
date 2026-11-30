import { cache } from "react"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { obtenerCuentaBackend } from "@/lib/auth/backend"
import { COOKIE_ROL, COOKIE_SESION, COOKIE_SESION_BACKEND, modoAuth } from "@/lib/auth/constants"
import { resolverSesion, rolInicial, type Sesion } from "@/lib/auth/sesion"
import type { Role } from "@/lib/types"

/**
 * Lee la sesión (solo servidor). Es la comprobación segura: en el modo backend valida el token
 * contra la API en cada petición. `cache` evita repetir la llamada dentro de una misma petición.
 */
export const leerSesion = cache(async (): Promise<Sesion | null> => {
  const almacen = await cookies()
  if (modoAuth() !== "backend") return resolverSesion(almacen.get(COOKIE_SESION)?.value)

  const cuenta = await obtenerCuentaBackend(almacen.get(COOKIE_SESION_BACKEND)?.value)
  if (!cuenta || cuenta.estado !== "activo") return null
  const rolCookie = almacen.get(COOKIE_ROL)?.value as Role | undefined
  const rolActivo = rolCookie && cuenta.roles.includes(rolCookie) ? rolCookie : rolInicial(cuenta)
  return { cuenta, rolActivo }
})

/** Exige una sesión válida; si no la hay, limpia las cookies y vuelve al login. */
export async function requerirSesion(): Promise<Sesion> {
  const sesion = await leerSesion()
  if (!sesion) redirect("/salir")
  return sesion
}
