/** Cookie de la sesión de DEMOSTRACIÓN. No contiene secretos: es solo "cuenta:rol". */
export const COOKIE_SESION = "am_sesion_demo"

/** Cookie con el token opaco que emite el backend. Solo la lee el servidor de Next (httpOnly). */
export const COOKIE_SESION_BACKEND = "am_sesion"

/** Rol activo elegido en una cuenta con varios roles. Se valida siempre contra los roles de la cuenta. */
export const COOKIE_ROL = "am_rol"

export type ModoAuth = "backend" | "demo" | "no-disponible"

/**
 * URL base de la API (por ejemplo http://localhost:3001/api/v1). Solo se usa en el servidor de Next:
 * el navegador nunca llama al backend directamente.
 */
export function urlBackend(): string | null {
  const url = process.env.AUTH_BACKEND_URL?.trim()
  return url ? url.replace(/\/+$/, "") : null
}

/**
 * El proveedor de demostración solo está activo en desarrollo y si NO hay backend configurado.
 * Para usarlo con una compilación de producción local (por ejemplo `next start`) hay que activar
 * AUTH_DEMO=true de forma explícita. Nunca debe activarse en un despliegue real.
 */
export function demoHabilitado(): boolean {
  if (urlBackend()) return false
  return process.env.NODE_ENV !== "production" || process.env.AUTH_DEMO === "true"
}

export function modoAuth(): ModoAuth {
  if (urlBackend()) return "backend"
  return demoHabilitado() ? "demo" : "no-disponible"
}
