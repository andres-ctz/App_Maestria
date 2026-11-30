import { cookies } from "next/headers"
import { COOKIE_SESION_BACKEND, urlBackend } from "@/lib/auth/constants"
import type { Role } from "@/lib/types"

/**
 * Cliente de `/usuarios` del backend (solo servidor). Envía el token de la sesión del usuario:
 * el backend decide si tiene permiso (rol de administrador). La interfaz solo lo refleja.
 */

type RolBackend = "administrador" | "coordinador" | "tutor" | "postulante"

const A_FRONTEND: Record<RolBackend, Role> = {
  administrador: "admin",
  coordinador: "coordinador",
  tutor: "tutor",
  postulante: "postulante",
}
const A_BACKEND: Record<Role, RolBackend> = {
  admin: "administrador",
  coordinador: "coordinador",
  tutor: "tutor",
  postulante: "postulante",
}

/** Cuenta tal como la ve el administrador en la pantalla de usuarios. */
export interface CuentaAdmin {
  id: string
  nombres: string
  apellidos: string
  correo: string
  identificacion: string
  telefono: string
  roles: Role[]
  estado: "activo" | "inactivo"
  protegida: boolean
  correoVerificado: boolean
  /** Cuenta institucional que todavía no creó su contraseña. */
  activacionPendiente: boolean
  ultimoAccesoEn: string | null
}

export interface FiltrosUsuarios {
  busqueda?: string
  rol?: Role
  estado?: "activo" | "inactivo"
  pagina?: number
}

export interface PaginaUsuarios {
  usuarios: CuentaAdmin[]
  total: number
  pagina: number
  tamano: number
}

export type ResultadoApi<T> = { ok: true; datos: T } | { ok: false; estado: number; error: string; mensaje: string }

interface UsuarioApi {
  id: string
  nombres: string
  apellidos: string
  correo: string
  numeroIdentificacion: string
  telefono: string
  roles: RolBackend[]
  estado: "activo" | "inactivo"
  protegida: boolean
  correoVerificado: boolean
  activacionPendiente: boolean
  ultimoAccesoEn: string | null
}

function aCuenta(u: UsuarioApi): CuentaAdmin {
  return {
    id: u.id,
    nombres: u.nombres,
    apellidos: u.apellidos,
    correo: u.correo,
    identificacion: u.numeroIdentificacion,
    telefono: u.telefono,
    roles: u.roles.map((r) => A_FRONTEND[r]),
    estado: u.estado,
    protegida: u.protegida,
    correoVerificado: u.correoVerificado,
    activacionPendiente: u.activacionPendiente,
    ultimoAccesoEn: u.ultimoAccesoEn,
  }
}

const MENSAJE_GENERICO = "No se pudo completar la operación. Inténtalo de nuevo."

async function llamar<T>(ruta: string, init: RequestInit = {}): Promise<ResultadoApi<T>> {
  const base = urlBackend()
  if (!base) return { ok: false, estado: 503, error: "no-disponible", mensaje: "El backend no está configurado." }
  const token = (await cookies()).get(COOKIE_SESION_BACKEND)?.value
  try {
    const respuesta = await fetch(`${base}${ruta}`, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: {
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...(token ? { cookie: `${COOKIE_SESION_BACKEND}=${encodeURIComponent(token)}` } : {}),
      },
    })
    const cuerpo = (await respuesta.json().catch(() => null)) as Record<string, unknown> | null
    if (respuesta.ok) return { ok: true, datos: cuerpo as T }
    const mensajeValidacion = Array.isArray(cuerpo?.message) ? String(cuerpo.message[0]) : null
    return {
      ok: false,
      estado: respuesta.status,
      error: typeof cuerpo?.error === "string" ? cuerpo.error : "error",
      mensaje: typeof cuerpo?.mensaje === "string" ? cuerpo.mensaje : (mensajeValidacion ?? MENSAJE_GENERICO),
    }
  } catch {
    return { ok: false, estado: 503, error: "no-disponible", mensaje: "El servicio no responde en este momento." }
  }
}

export async function listarUsuarios(filtros: FiltrosUsuarios): Promise<ResultadoApi<PaginaUsuarios>> {
  const params = new URLSearchParams()
  if (filtros.busqueda?.trim()) params.set("busqueda", filtros.busqueda.trim())
  if (filtros.rol) params.set("rol", A_BACKEND[filtros.rol])
  if (filtros.estado) params.set("estado", filtros.estado)
  if (filtros.pagina && filtros.pagina > 1) params.set("pagina", String(filtros.pagina))
  const r = await llamar<{ usuarios: UsuarioApi[]; total: number; pagina: number; tamano: number }>(
    `/usuarios${params.size ? `?${params}` : ""}`,
  )
  return r.ok ? { ok: true, datos: { ...r.datos, usuarios: r.datos.usuarios.map(aCuenta) } } : r
}

async function cambio(ruta: string, metodo: "PUT" | "POST", cuerpo: unknown): Promise<ResultadoApi<CuentaAdmin>> {
  const r = await llamar<{ usuario: UsuarioApi }>(ruta, { method: metodo, body: JSON.stringify(cuerpo) })
  return r.ok ? { ok: true, datos: aCuenta(r.datos.usuario) } : r
}

export function actualizarRoles(id: string, roles: Role[]) {
  return cambio(`/usuarios/${encodeURIComponent(id)}/roles`, "PUT", { roles: roles.map((r) => A_BACKEND[r]) })
}

export function desactivarUsuario(id: string, motivo?: string) {
  return cambio(`/usuarios/${encodeURIComponent(id)}/desactivar`, "POST", motivo?.trim() ? { motivo: motivo.trim() } : {})
}

export function reactivarUsuario(id: string) {
  return cambio(`/usuarios/${encodeURIComponent(id)}/reactivar`, "POST", {})
}

export interface DatosCuentaNueva {
  tipoIdentificacion: "cedula" | "pasaporte"
  numeroIdentificacion: string
  nombres: string
  apellidos: string
  correo: string
  telefono: string
  roles: Role[]
}

/** Alta institucional: la cuenta nace sin contraseña y la persona recibe un enlace para crearla. */
export function crearUsuario(datos: DatosCuentaNueva) {
  return cambio("/usuarios", "POST", { ...datos, roles: datos.roles.map((r) => A_BACKEND[r]) })
}

export function reenviarActivacion(id: string) {
  return cambio(`/usuarios/${encodeURIComponent(id)}/reenviar-activacion`, "POST", {})
}
