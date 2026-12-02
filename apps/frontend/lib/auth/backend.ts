import { COOKIE_SESION_BACKEND, urlBackend } from "@/lib/auth/constants"
import { usuarios as usuariosDemo } from "@/lib/mock-data"
import type { Role, Usuario } from "@/lib/types"

/**
 * Cliente del backend para la autenticación. Solo se ejecuta en el servidor de Next
 * (Server Actions, componentes de servidor y rutas): el navegador nunca llama a la API.
 */

/** Cuenta tal como la devuelve `GET /auth/sesion` del backend. */
export interface UsuarioBackend {
  id: string
  nombres: string
  apellidos: string
  correo: string
  roles: ("administrador" | "coordinador" | "tutor" | "postulante")[]
  estado: "activo" | "inactivo"
  protegida: boolean
  /** Solo en cuentas con rol postulante. */
  situacion?: { tieneMatricula: boolean }
}

export type ErrorBackend =
  | "credenciales"
  | "desactivada"
  | "correo-no-verificado"
  | "demasiados-intentos"
  | "no-disponible"

export interface ContextoCliente {
  /** IP del navegador, para que el límite de intentos del backend sea por persona y no por servidor. */
  ip?: string | null
  agenteUsuario?: string | null
}

const ROL_FRONTEND: Record<UsuarioBackend["roles"][number], Role> = {
  administrador: "admin",
  coordinador: "coordinador",
  tutor: "tutor",
  postulante: "postulante",
}

const TIEMPO_MAXIMO_MS = 5000

function iniciales(nombres: string, apellidos: string): string {
  return `${nombres.trim().charAt(0)}${apellidos.trim().charAt(0)}`.toUpperCase()
}

/**
 * Convierte la cuenta del backend al tipo `Usuario` del frontend.
 *
 * PUENTE TEMPORAL: los módulos de negocio (cursos, estudiantes, postulaciones) siguen con datos de
 * ejemplo que se buscan por el id de las cuentas demo. Si el correo coincide con una cuenta demo,
 * se reutilizan su id y su situación para que esas pantallas sigan mostrando datos. La identidad,
 * los roles y el estado vienen siempre del backend. Se retira cuando cada módulo lea del backend.
 */
export function aUsuarioFrontend(u: UsuarioBackend): Usuario {
  const demo = usuariosDemo.find((d) => d.email === u.correo)
  return {
    id: demo?.id ?? u.id,
    nombre: `${u.nombres} ${u.apellidos}`.trim(),
    email: u.correo,
    roles: u.roles.map((r) => ROL_FRONTEND[r]),
    estado: u.estado,
    ultimoAcceso: demo?.ultimoAcceso ?? "",
    iniciales: iniciales(u.nombres, u.apellidos),
    protegida: u.protegida,
    // Con el backend, «Mis postulaciones» está siempre disponible (puede estar vacía) y la matrícula
    // la informa el propio backend (§8): ya no sale de los datos de ejemplo.
    situacion: u.roles.includes("postulante")
      ? { tienePostulaciones: true, tieneMatricula: u.situacion?.tieneMatricula ?? false }
      : undefined,
  }
}

function encabezadosCliente(cliente: ContextoCliente): Record<string, string> {
  const h: Record<string, string> = {}
  if (cliente.ip) h["x-forwarded-for"] = cliente.ip
  if (cliente.agenteUsuario) h["user-agent"] = cliente.agenteUsuario.slice(0, 512)
  return h
}

function extraerToken(respuesta: Response): string | null {
  for (const cookie of respuesta.headers.getSetCookie()) {
    const [par] = cookie.split(";")
    const separador = par.indexOf("=")
    if (separador > 0 && par.slice(0, separador).trim() === COOKIE_SESION_BACKEND) {
      const valor = par.slice(separador + 1).trim()
      return valor || null
    }
  }
  return null
}

async function llamar(ruta: string, init: RequestInit): Promise<Response | null> {
  const base = urlBackend()
  if (!base) return null
  try {
    return await fetch(`${base}${ruta}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS) })
  } catch {
    return null
  }
}

export async function iniciarSesionBackend(
  correo: string,
  contrasena: string,
  cliente: ContextoCliente = {},
): Promise<{ ok: true; token: string; cuenta: Usuario } | { ok: false; error: ErrorBackend }> {
  const respuesta = await llamar("/auth/inicio-sesion", {
    method: "POST",
    headers: { "content-type": "application/json", ...encabezadosCliente(cliente) },
    body: JSON.stringify({ correo, contrasena }),
  })
  if (!respuesta) return { ok: false, error: "no-disponible" }

  if (respuesta.status === 200) {
    const token = extraerToken(respuesta)
    const cuerpo = (await respuesta.json().catch(() => null)) as { usuario?: UsuarioBackend } | null
    if (!token || !cuerpo?.usuario) return { ok: false, error: "no-disponible" }
    return { ok: true, token, cuenta: aUsuarioFrontend(cuerpo.usuario) }
  }
  if (respuesta.status === 429) return { ok: false, error: "demasiados-intentos" }
  // 400: el correo o la contraseña no tienen un formato válido; se responde igual que credenciales incorrectas.
  if (respuesta.status === 400 || respuesta.status === 401) return { ok: false, error: "credenciales" }
  if (respuesta.status === 403) {
    const cuerpo = (await respuesta.json().catch(() => null)) as { error?: string } | null
    return { ok: false, error: cuerpo?.error === "correo-no-verificado" ? "correo-no-verificado" : "desactivada" }
  }
  return { ok: false, error: "no-disponible" }
}

/** Cuenta de la sesión o null si el token no es válido, caducó o el backend no responde. */
export async function obtenerCuentaBackend(token: string | undefined): Promise<Usuario | null> {
  if (!token) return null
  const respuesta = await llamar("/auth/sesion", {
    method: "GET",
    headers: { cookie: `${COOKIE_SESION_BACKEND}=${encodeURIComponent(token)}` },
  })
  if (!respuesta || respuesta.status !== 200) return null
  const cuerpo = (await respuesta.json().catch(() => null)) as { usuario?: UsuarioBackend } | null
  return cuerpo?.usuario ? aUsuarioFrontend(cuerpo.usuario) : null
}

/** Revoca la sesión en el backend. No falla si el backend no responde: las cookies se borran igual. */
export async function cerrarSesionBackend(token: string | undefined): Promise<void> {
  if (!token) return
  await llamar("/auth/cierre-sesion", {
    method: "POST",
    headers: { cookie: `${COOKIE_SESION_BACKEND}=${encodeURIComponent(token)}` },
  })
}
