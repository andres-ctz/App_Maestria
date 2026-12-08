"use server"

import { revalidatePath } from "next/cache"
import type { ResultadoApi } from "@/lib/api/servidor"
import { registrarMatricula, retirarMatricula, verMatricula } from "@/lib/matriculas/api"
import { MOTIVO_MINIMO, mensajeErrorMatricula, type HistorialMatriculaApi } from "@/lib/matriculas/tipos"
import { leerSesion } from "@/lib/auth/session"
import type { Role } from "@/lib/types"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }
export type ResultadoHistorial = { ok: true; historial: HistorialMatriculaApi[] } | { ok: false; mensaje: string }

const GESTION: Role[] = ["admin", "coordinador"]
const SIN_PERMISO = "Tu sesión no tiene permiso para esta operación."

/** Experiencia de usuario: el backend vuelve a exigir el rol y el alcance del coordinador por programa. */
async function permitido(roles: Role[]): Promise<boolean> {
  const sesion = await leerSesion()
  return Boolean(sesion && roles.includes(sesion.rolActivo))
}

async function ejecutar(operacion: () => Promise<ResultadoApi<unknown>>): Promise<ResultadoAccion> {
  if (!(await permitido(GESTION))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorMatricula(r.error, r.mensaje) }
  revalidatePath("/matriculas")
  revalidatePath("/estudiante")
  return { ok: true }
}

export async function registrarMatriculaAction(postulacionId: string): Promise<ResultadoAccion> {
  return ejecutar(() => registrarMatricula(postulacionId))
}

export async function retirarMatriculaAction(matriculaId: string, motivo: string): Promise<ResultadoAccion> {
  const limpio = motivo.trim().slice(0, 500)
  if (limpio.length < MOTIVO_MINIMO) return { ok: false, mensaje: "Escribe el motivo del retiro." }
  return ejecutar(() => retirarMatricula(matriculaId, limpio))
}

export async function historialMatriculaAction(matriculaId: string): Promise<ResultadoHistorial> {
  if (!(await permitido(GESTION))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await verMatricula(matriculaId)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorMatricula(r.error, r.mensaje) }
  return { ok: true, historial: r.datos.matricula.historial }
}
