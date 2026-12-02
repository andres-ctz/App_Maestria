"use server"

import { revalidatePath } from "next/cache"
import type { ResultadoApi } from "@/lib/api/servidor"
import {
  crearAsignatura,
  crearModulo,
  editarAsignatura,
  editarCurso,
  editarModulo,
  mensajeErrorCurso,
  quitarAsignatura,
  quitarModulo,
  type CursoVistaApi,
  type DatosAsignatura,
  type DatosEstructura,
} from "@/lib/cursos/api"
import { leerSesion } from "@/lib/auth/session"
import type { Role } from "@/lib/types"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }

const GESTION: Role[] = ["admin", "coordinador"]
const SIN_PERMISO = "Tu sesión no tiene permiso para esta operación."

/** Experiencia de usuario: el backend vuelve a exigir el rol y el alcance del coordinador por programa. */
async function permitido(roles: Role[]): Promise<boolean> {
  const sesion = await leerSesion()
  return Boolean(sesion && roles.includes(sesion.rolActivo))
}

async function ejecutar(operacion: () => Promise<ResultadoApi<{ curso: CursoVistaApi }>>): Promise<ResultadoAccion> {
  if (!(await permitido(GESTION))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorCurso(r.error, r.mensaje) }
  revalidatePath("/cursos")
  revalidatePath("/cursos/[id]", "page")
  revalidatePath("/estudiante")
  return { ok: true }
}

const nombreValido = (nombre: string) => nombre.trim().length > 0
const SIN_NOMBRE: ResultadoAccion = { ok: false, mensaje: "Escribe el nombre." }

function limpiar<T extends DatosEstructura>(datos: T): T {
  return { ...datos, nombre: datos.nombre.trim(), descripcion: datos.descripcion?.trim() || null }
}

export async function editarCursoAction(cursoId: string, datos: { nombre: string; descripcion?: string | null }): Promise<ResultadoAccion> {
  if (!nombreValido(datos.nombre)) return SIN_NOMBRE
  return ejecutar(() => editarCurso(cursoId, limpiar(datos)))
}

export async function crearModuloAction(cursoId: string, datos: DatosEstructura): Promise<ResultadoAccion> {
  if (!nombreValido(datos.nombre)) return SIN_NOMBRE
  return ejecutar(() => crearModulo(cursoId, limpiar(datos)))
}

export async function editarModuloAction(moduloId: string, datos: DatosEstructura): Promise<ResultadoAccion> {
  if (!nombreValido(datos.nombre)) return SIN_NOMBRE
  return ejecutar(() => editarModulo(moduloId, limpiar(datos)))
}

export async function quitarModuloAction(moduloId: string): Promise<ResultadoAccion> {
  return ejecutar(() => quitarModulo(moduloId))
}

export async function crearAsignaturaAction(cursoId: string, datos: DatosAsignatura): Promise<ResultadoAccion> {
  if (!nombreValido(datos.nombre)) return SIN_NOMBRE
  return ejecutar(() => crearAsignatura(cursoId, limpiar(datos)))
}

export async function editarAsignaturaAction(asignaturaId: string, datos: DatosAsignatura): Promise<ResultadoAccion> {
  if (!nombreValido(datos.nombre)) return SIN_NOMBRE
  return ejecutar(() => editarAsignatura(asignaturaId, limpiar(datos)))
}

export async function quitarAsignaturaAction(asignaturaId: string): Promise<ResultadoAccion> {
  return ejecutar(() => quitarAsignatura(asignaturaId))
}
