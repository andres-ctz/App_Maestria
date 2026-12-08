"use server"

import { revalidatePath } from "next/cache"
import { leerSesion } from "@/lib/auth/session"
import type { Role } from "@/lib/types"
import type { ResultadoApi } from "@/lib/api/servidor"
import {
  asignarCoordinador,
  asociarPeriodo,
  cambiarAsignacion,
  reasignarCoordinador,
  cambiarEstado,
  guardarFacultad,
  guardarPeriodo,
  guardarPrograma,
  quitarPeriodo,
  type CambioAsignacion,
  type DatosFacultad,
  type DatosPeriodo,
  type DatosPrograma,
  type EstadoCatalogo,
  type Recurso,
} from "@/lib/institucional/api"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }

const RUTAS = ["/facultades", "/programas", "/periodos"]

/**
 * Las escrituras de este módulo son del administrador (D-024), salvo editar los datos de un programa,
 * que también puede el coordinador en sus programas (D-045). Esta comprobación es de experiencia de
 * usuario: el backend vuelve a exigir el rol, el alcance y las reglas.
 */
async function ejecutar(operacion: () => Promise<ResultadoApi<unknown>>, roles: Role[] = ["admin"]): Promise<ResultadoAccion> {
  const sesion = await leerSesion()
  if (!sesion?.cuenta.roles.some((r) => roles.includes(r))) return { ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: r.mensaje }
  for (const ruta of RUTAS) revalidatePath(ruta)
  return { ok: true }
}

const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim()
const opcional = (v: FormDataEntryValue | null) => texto(v) || null

export async function guardarFacultadAction(facultadId: string | undefined, datos: FormData): Promise<ResultadoAccion> {
  const d: DatosFacultad = { codigo: texto(datos.get("codigo")), nombre: texto(datos.get("nombre")), descripcion: opcional(datos.get("descripcion")) }
  if (!d.codigo || !d.nombre) return { ok: false, mensaje: "Escribe el código y el nombre." }
  return ejecutar(() => guardarFacultad(d, facultadId))
}

export async function guardarProgramaAction(programaId: string | undefined, datos: FormData): Promise<ResultadoAccion> {
  const valor = texto(datos.get("duracionValor"))
  const d: DatosPrograma = {
    codigo: texto(datos.get("codigo")),
    nombre: texto(datos.get("nombre")),
    facultadId: texto(datos.get("facultadId")),
    modalidad: texto(datos.get("modalidad")) as DatosPrograma["modalidad"],
    descripcion: opcional(datos.get("descripcion")),
    informacionAcademica: opcional(datos.get("informacionAcademica")),
    duracionValor: valor ? Number(valor) : null,
    duracionUnidad: valor ? (texto(datos.get("duracionUnidad")) as DatosPrograma["duracionUnidad"]) : null,
  }
  if (!d.codigo || !d.nombre || !d.facultadId || !d.modalidad) return { ok: false, mensaje: "Completa el código, el nombre, la facultad y la modalidad." }
  if (valor && (!Number.isInteger(d.duracionValor) || (d.duracionValor ?? 0) < 1)) return { ok: false, mensaje: "La duración debe ser un número entero mayor que cero." }
  return ejecutar(() => guardarPrograma(d, programaId), programaId ? ["admin", "coordinador"] : ["admin"])
}

export async function guardarPeriodoAction(periodoId: string | undefined, datos: FormData): Promise<ResultadoAccion> {
  const d: DatosPeriodo = {
    codigo: texto(datos.get("codigo")),
    nombre: texto(datos.get("nombre")),
    fechaInicio: texto(datos.get("fechaInicio")),
    fechaFin: texto(datos.get("fechaFin")),
  }
  if (!d.codigo || !d.nombre || !d.fechaInicio || !d.fechaFin) return { ok: false, mensaje: "Completa todos los campos." }
  if (d.fechaFin <= d.fechaInicio) return { ok: false, mensaje: "La fecha de fin debe ser posterior a la fecha de inicio." }
  return ejecutar(() => guardarPeriodo(d, periodoId))
}

export async function cambiarEstadoAction(recurso: Recurso, id: string, estado: EstadoCatalogo, motivo: string): Promise<ResultadoAccion> {
  return ejecutar(() => cambiarEstado(recurso, id, estado, motivo.trim().slice(0, 500) || undefined))
}

export async function asociarPeriodoAction(programaId: string, periodoId: string): Promise<ResultadoAccion> {
  return ejecutar(() => asociarPeriodo(programaId, periodoId))
}

export async function quitarPeriodoAction(programaId: string, periodoId: string): Promise<ResultadoAccion> {
  return ejecutar(() => quitarPeriodo(programaId, periodoId))
}

export async function asignarCoordinadorAction(programaId: string, coordinadorId: string, motivo: string): Promise<ResultadoAccion> {
  if (!coordinadorId) return { ok: false, mensaje: "Elige un coordinador." }
  return ejecutar(() => asignarCoordinador(programaId, coordinadorId, motivo.trim().slice(0, 500) || undefined))
}

export async function reasignarCoordinadorAction(asignacionId: string, coordinadorId: string, motivo: string): Promise<ResultadoAccion> {
  if (!coordinadorId) return { ok: false, mensaje: "Elige el nuevo coordinador." }
  if (motivo.trim().length < 3) return { ok: false, mensaje: "Escribe el motivo." }
  return ejecutar(() => reasignarCoordinador(asignacionId, coordinadorId, motivo.trim().slice(0, 500)))
}

export async function cambiarAsignacionAction(asignacionId: string, cambio: CambioAsignacion, motivo: string): Promise<ResultadoAccion> {
  if (motivo.trim().length < 3) return { ok: false, mensaje: "Escribe el motivo." }
  return ejecutar(() => cambiarAsignacion(asignacionId, cambio, motivo.trim().slice(0, 500)))
}
