import { llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import type { Role } from "@/lib/types"
import { aDiagnostico, type DiagnosticoAnonimizacion } from "@/lib/usuarios/anonimizacion"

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
  /** Cuándo se anonimizó la cuenta (D-411); nulo si no lo está. Una cuenta anonimizada no se reactiva. */
  anonimizadaEn: string | null
}

export interface FiltrosUsuarios {
  busqueda?: string
  rol?: Role
  estado?: "activo" | "inactivo"
  pagina?: number
  /** Tamaño de página (el backend admite hasta 100). */
  tamano?: number
}

export interface PaginaUsuarios {
  usuarios: CuentaAdmin[]
  total: number
  pagina: number
  tamano: number
}

export type { ResultadoApi }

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
  anonimizadoEn?: string | null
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
    anonimizadaEn: u.anonimizadoEn ?? null,
  }
}

const llamar = llamarApi

export async function listarUsuarios(filtros: FiltrosUsuarios): Promise<ResultadoApi<PaginaUsuarios>> {
  const params = new URLSearchParams()
  if (filtros.busqueda?.trim()) params.set("busqueda", filtros.busqueda.trim())
  if (filtros.rol) params.set("rol", A_BACKEND[filtros.rol])
  if (filtros.estado) params.set("estado", filtros.estado)
  if (filtros.pagina && filtros.pagina > 1) params.set("pagina", String(filtros.pagina))
  if (filtros.tamano) params.set("tamano", String(filtros.tamano))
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

/** Cuántas asignaciones de tutor vigentes tiene la cuenta (D-092): para avisar antes de desactivarla. */
export function contarAsignacionesTutorVigentes(id: string) {
  return llamar<{ total: number }>(`/usuarios/${encodeURIComponent(id)}/asignaciones-tutor-vigentes`)
}

/** Qué se haría al anonimizar la cuenta y qué lo impide (D-411). No modifica nada. */
export async function diagnosticarAnonimizacion(id: string): Promise<ResultadoApi<DiagnosticoAnonimizacion>> {
  const r = await llamar<unknown>(`/usuarios/${encodeURIComponent(id)}/anonimizacion`)
  if (!r.ok) return r
  const d = aDiagnostico(r.datos)
  return d ? { ok: true, datos: d } : { ok: false, estado: 502, error: "respuesta-invalida", mensaje: "La respuesta del servidor no es válida." }
}

/** Pedido de eliminación: motivo y confirmación escribiendo la identificación. Irreversible. */
export function anonimizarUsuario(id: string, motivo: string, confirmacion: string) {
  return llamar<unknown>(`/usuarios/${encodeURIComponent(id)}/anonimizar`, { method: "POST", body: JSON.stringify({ motivo: motivo.trim(), confirmacion: confirmacion.trim() }) })
}
