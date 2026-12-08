"use server"

import { revalidatePath } from "next/cache"
import type { ResultadoApi } from "@/lib/api/servidor"
import {
  crearAsignatura,
  asignarTutor,
  cambiarAsignacionTutor,
  crearModulo,
  editarAsignatura,
  editarCurso,
  editarModulo,
  mensajeErrorCurso,
  quitarAsignatura,
  quitarModulo,
  reasignarTutor,
  type DatosAsignarTutor,
  type DatosAsignatura,
  type DatosEstructura,
} from "@/lib/cursos/api"
import { leerSesion } from "@/lib/auth/session"
import type { Role } from "@/lib/types"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }

const GESTION: Role[] = ["admin", "coordinador"]
/** Asignar, suspender, reactivar, finalizar y reasignar tutores es solo del administrador (D-084, D-095). */
const SOLO_ADMIN: Role[] = ["admin"]
const SIN_PERMISO = "Tu sesión no tiene permiso para esta operación."

/** Experiencia de usuario: el backend vuelve a exigir el rol y el alcance del coordinador por programa. */
async function permitido(roles: Role[]): Promise<boolean> {
  const sesion = await leerSesion()
  return Boolean(sesion && roles.includes(sesion.rolActivo))
}

async function ejecutar(operacion: () => Promise<ResultadoApi<unknown>>, roles: Role[] = GESTION): Promise<ResultadoAccion> {
  if (!(await permitido(roles))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorCurso(r.error, r.mensaje) }
  revalidatePath("/cursos")
  revalidatePath("/cursos/[id]", "page")
  revalidatePath("/estudiante")
  return { ok: true }
}

/** Un id válido tiene el mismo formato que las rutas; el resto ni se envía al backend. */
const idValido = (x: unknown): boolean => typeof x === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(x)
const ID_INVALIDO: ResultadoAccion = { ok: false, mensaje: "El elemento no es válido. Actualiza la página." }
const nombreValido = (nombre: string) => nombre.trim().length > 0
const SIN_NOMBRE: ResultadoAccion = { ok: false, mensaje: "Escribe el nombre." }

function limpiar<T extends DatosEstructura>(datos: T): T {
  return { ...datos, nombre: datos.nombre.trim(), descripcion: datos.descripcion?.trim() || null }
}

export async function editarCursoAction(cursoId: string, datos: { nombre: string; descripcion?: string | null }): Promise<ResultadoAccion> {
  if (!idValido(cursoId)) return ID_INVALIDO
  if (!nombreValido(datos.nombre)) return SIN_NOMBRE
  return ejecutar(() => editarCurso(cursoId, limpiar(datos)))
}

export async function crearModuloAction(cursoId: string, datos: DatosEstructura): Promise<ResultadoAccion> {
  if (!idValido(cursoId)) return ID_INVALIDO
  if (!nombreValido(datos.nombre)) return SIN_NOMBRE
  return ejecutar(() => crearModulo(cursoId, limpiar(datos)))
}

export async function editarModuloAction(moduloId: string, datos: DatosEstructura): Promise<ResultadoAccion> {
  if (!idValido(moduloId)) return ID_INVALIDO
  if (!nombreValido(datos.nombre)) return SIN_NOMBRE
  return ejecutar(() => editarModulo(moduloId, limpiar(datos)))
}

export async function quitarModuloAction(moduloId: string): Promise<ResultadoAccion> {
  if (!idValido(moduloId)) return ID_INVALIDO
  return ejecutar(() => quitarModulo(moduloId))
}

export async function crearAsignaturaAction(cursoId: string, datos: DatosAsignatura): Promise<ResultadoAccion> {
  if (!idValido(cursoId)) return ID_INVALIDO
  if (!nombreValido(datos.nombre)) return SIN_NOMBRE
  return ejecutar(() => crearAsignatura(cursoId, limpiar(datos)))
}

export async function editarAsignaturaAction(asignaturaId: string, datos: DatosAsignatura): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId)) return ID_INVALIDO
  if (!nombreValido(datos.nombre)) return SIN_NOMBRE
  return ejecutar(() => editarAsignatura(asignaturaId, limpiar(datos)))
}

export async function quitarAsignaturaAction(asignaturaId: string): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId)) return ID_INVALIDO
  return ejecutar(() => quitarAsignatura(asignaturaId))
}

// ------------------------------------------------------------------ tutores (solo administrador)
const MOTIVO_MIN = 3
const MOTIVO_MAX = 500
const SIN_MOTIVO: ResultadoAccion = { ok: false, mensaje: `Escribe el motivo (de ${MOTIVO_MIN} a ${MOTIVO_MAX} caracteres).` }
const motivoValido = (motivo: string) => motivo.trim().length >= MOTIVO_MIN && motivo.trim().length <= MOTIVO_MAX

export async function asignarTutorAction(cursoId: string, datos: DatosAsignarTutor): Promise<ResultadoAccion> {
  if (!idValido(cursoId)) return ID_INVALIDO
  if (!datos.tutorId) return { ok: false, mensaje: "Elige un tutor." }
  const motivo = datos.motivo?.trim()
  if (motivo && motivo.length > MOTIVO_MAX) return SIN_MOTIVO
  return ejecutar(() => asignarTutor(cursoId, { tutorId: datos.tutorId, asignaturaId: datos.asignaturaId ?? null, ...(motivo ? { motivo } : {}) }), SOLO_ADMIN)
}

export async function cambiarAsignacionTutorAction(asignacionId: string, accion: "suspender" | "reactivar" | "finalizar", motivo: string): Promise<ResultadoAccion> {
  if (!idValido(asignacionId)) return ID_INVALIDO
  if (!(["suspender", "reactivar", "finalizar"] as string[]).includes(accion)) return { ok: false, mensaje: SIN_PERMISO }
  if (!motivoValido(motivo)) return SIN_MOTIVO
  return ejecutar(() => cambiarAsignacionTutor(asignacionId, accion, motivo.trim()), SOLO_ADMIN)
}

export async function reasignarTutorAction(asignacionId: string, nuevoTutorId: string, motivo: string): Promise<ResultadoAccion> {
  if (!idValido(asignacionId)) return ID_INVALIDO
  if (!nuevoTutorId) return { ok: false, mensaje: "Elige el nuevo tutor." }
  if (!motivoValido(motivo)) return SIN_MOTIVO
  return ejecutar(() => reasignarTutor(asignacionId, nuevoTutorId, motivo.trim()), SOLO_ADMIN)
}
