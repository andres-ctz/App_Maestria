"use server"

import { revalidatePath } from "next/cache"
import { leerSesion } from "@/lib/auth/session"
import type { ResultadoApi } from "@/lib/api/servidor"
import {
  anularRegistro,
  cambiarEstadoCompromiso,
  crearCompromiso,
  crearRegistro,
  cuerpoAnulacion,
  cuerpoCompromiso,
  cuerpoEstado,
  cuerpoRegistro,
  idValido,
  mensajeErrorSeguimiento,
  validarAnulacion,
  validarCompromiso,
  validarEstado,
  validarRegistro,
  verSeguimientoGestion,
  type DetalleSeguimientoApi,
  type EstadoNuevoApi,
  type FormularioCompromiso,
  type FormularioRegistro,
} from "@/lib/seguimiento/api"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }

const SIN_PERMISO = "Tu sesión no tiene permiso para esta operación."
const ID_INVALIDO = { ok: false, mensaje: "El elemento no es válido. Actualiza la página." } as const

/** Solo el tutor escribe (D-278); el backend vuelve a exigir el rol y el alcance. */
async function ejecutar(matriculaId: string, operacion: () => Promise<ResultadoApi<unknown>>): Promise<ResultadoAccion> {
  if ((await leerSesion())?.rolActivo !== "tutor") return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorSeguimiento(r.error, r.mensaje) }
  revalidatePath(`/tutor/estudiantes/${matriculaId}`)
  revalidatePath("/tutor")
  return { ok: true }
}

/** Lo que llega del cliente no es de fiar: se fuerzan los campos a texto antes de validar. */
function limpiarRegistro(f: unknown): FormularioRegistro | null {
  if (!f || typeof f !== "object") return null
  const o = f as Record<string, unknown>
  const s = (x: unknown) => (typeof x === "string" ? x : "")
  return { tipo: s(o.tipo) as FormularioRegistro["tipo"], medio: s(o.medio), resultado: s(o.resultado), fechaContacto: s(o.fechaContacto), descripcion: s(o.descripcion), asignaturaId: s(o.asignaturaId) }
}
function limpiarCompromiso(f: unknown): FormularioCompromiso | null {
  if (!f || typeof f !== "object") return null
  const o = f as Record<string, unknown>
  const s = (x: unknown) => (typeof x === "string" ? x : "")
  return { descripcion: s(o.descripcion), fechaLimite: s(o.fechaLimite), registroId: s(o.registroId) }
}
const INVALIDO = { ok: false, mensaje: "Los datos no son válidos." } as const

export async function crearRegistroAction(matriculaId: string, formulario: FormularioRegistro): Promise<ResultadoAccion> {
  if (!idValido(matriculaId)) return ID_INVALIDO
  const f = limpiarRegistro(formulario)
  if (!f) return INVALIDO
  const e = validarRegistro(f)
  if (e) return { ok: false, mensaje: e.mensaje }
  return ejecutar(matriculaId, () => crearRegistro(matriculaId, cuerpoRegistro(f)))
}

export async function crearCompromisoAction(matriculaId: string, formulario: FormularioCompromiso): Promise<ResultadoAccion> {
  if (!idValido(matriculaId)) return ID_INVALIDO
  const f = limpiarCompromiso(formulario)
  if (!f) return INVALIDO
  const e = validarCompromiso(f)
  if (e) return { ok: false, mensaje: e.mensaje }
  return ejecutar(matriculaId, () => crearCompromiso(matriculaId, cuerpoCompromiso(f)))
}

export async function cambiarEstadoCompromisoAction(matriculaId: string, compromisoId: string, estado: EstadoNuevoApi, motivo: string): Promise<ResultadoAccion> {
  if (!idValido(matriculaId) || !idValido(compromisoId)) return ID_INVALIDO
  const m = typeof motivo === "string" ? motivo : ""
  const e = validarEstado(estado, m)
  if (e) return { ok: false, mensaje: e.mensaje }
  return ejecutar(matriculaId, () => cambiarEstadoCompromiso(compromisoId, cuerpoEstado(estado, m)))
}

export async function anularRegistroAction(matriculaId: string, registroId: string, motivo: string, reemplazo: FormularioRegistro | null = null): Promise<ResultadoAccion> {
  if (!idValido(matriculaId) || !idValido(registroId)) return ID_INVALIDO
  const m = typeof motivo === "string" ? motivo : ""
  const r = reemplazo ? limpiarRegistro(reemplazo) : null
  if (reemplazo && !r) return INVALIDO
  const e = validarAnulacion(m, r)
  if (e) return { ok: false, mensaje: e.mensaje }
  return ejecutar(matriculaId, () => anularRegistro(registroId, cuerpoAnulacion(m, r)))
}

/** Detalle de solo lectura para la ficha de «Estudiantes y seguimiento»: administrador y coordinador (D-278). */
export async function cargarDetalleGestionAction(matriculaId: string): Promise<{ ok: true; detalle: DetalleSeguimientoApi } | { ok: false; mensaje: string }> {
  if (!idValido(matriculaId)) return { ok: false, mensaje: ID_INVALIDO.mensaje }
  const rol = (await leerSesion())?.rolActivo
  if (rol !== "admin" && rol !== "coordinador") return { ok: false, mensaje: SIN_PERMISO }
  const r = await verSeguimientoGestion(matriculaId)
  return r.ok ? { ok: true, detalle: r.datos } : { ok: false, mensaje: mensajeErrorSeguimiento(r.error, r.mensaje) }
}
