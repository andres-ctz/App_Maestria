"use server"

import { revalidatePath } from "next/cache"
import type { ResultadoApi } from "@/lib/api/servidor"
import {
  aceptarOferta,
  anularOferta,
  decidirAdmision,
  listarDecisiones,
  ofrecerVacante,
  rechazarOferta,
} from "@/lib/admisiones/api"
import { MOTIVO_MINIMO, mensajeErrorAdmision, type DecisionApi, type ResultadoAdmisionApi } from "@/lib/admisiones/tipos"
import { leerSesion } from "@/lib/auth/session"
import type { Role } from "@/lib/types"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }
export type ResultadoDecisiones = { ok: true; decisiones: DecisionApi[] } | { ok: false; mensaje: string }

const POSTULANTE: Role[] = ["postulante"]
const GESTION: Role[] = ["admin", "coordinador"]

/** Experiencia de usuario: el backend vuelve a exigir el rol, el alcance del coordinador y quién cambia decisiones. */
async function permitido(roles: Role[]): Promise<boolean> {
  const sesion = await leerSesion()
  return Boolean(sesion?.cuenta.roles.some((r) => roles.includes(r)))
}

async function ejecutar(roles: Role[], operacion: () => Promise<ResultadoApi<unknown>>): Promise<ResultadoAccion> {
  if (!(await permitido(roles))) return { ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorAdmision(r.error, r.mensaje) }
  revalidatePath("/admisiones")
  revalidatePath("/postulaciones")
  revalidatePath("/postulante/postulaciones")
  return { ok: true }
}

// ------------------------------------------------------------------ gestión

export async function decidirAction(postulacionId: string, resultado: ResultadoAdmisionApi, observaciones: string): Promise<ResultadoAccion> {
  const motivo = observaciones.trim().slice(0, 1000)
  if (resultado === "no_admitida" && motivo.length < MOTIVO_MINIMO) return { ok: false, mensaje: "Escribe el motivo." }
  return ejecutar(GESTION, () => decidirAdmision(postulacionId, resultado, motivo || undefined))
}

export async function ofrecerVacanteAction(postulacionId: string, fechaLimite: string, motivoSalto: string): Promise<ResultadoAccion> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaLimite)) return { ok: false, mensaje: "Elige la fecha límite para responder." }
  return ejecutar(GESTION, () => ofrecerVacante(postulacionId, fechaLimite, motivoSalto.trim().slice(0, 500) || undefined))
}

export async function anularOfertaAction(ofertaId: string, motivo: string): Promise<ResultadoAccion> {
  if (motivo.trim().length < MOTIVO_MINIMO) return { ok: false, mensaje: "Escribe el motivo de la anulación." }
  return ejecutar(GESTION, () => anularOferta(ofertaId, motivo.trim().slice(0, 500)))
}

export async function historialDecisionesAction(postulacionId: string): Promise<ResultadoDecisiones> {
  if (!(await permitido(GESTION))) return { ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." }
  const r = await listarDecisiones(postulacionId)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorAdmision(r.error, r.mensaje) }
  return { ok: true, decisiones: r.datos.decisiones }
}

// ------------------------------------------------------------------ postulante

export async function aceptarOfertaAction(ofertaId: string): Promise<ResultadoAccion> {
  return ejecutar(POSTULANTE, () => aceptarOferta(ofertaId))
}

/** Rechazar equivale a desistir: la postulación pasa a «No admitida» (D-054). */
export async function rechazarOfertaAction(ofertaId: string): Promise<ResultadoAccion> {
  return ejecutar(POSTULANTE, () => rechazarOferta(ofertaId))
}
