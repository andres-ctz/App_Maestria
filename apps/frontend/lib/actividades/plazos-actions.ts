"use server"

import { revalidatePath } from "next/cache"
import { leerSesion } from "@/lib/auth/session"
import { aprobarSolicitudPlazo, cancelarSolicitudPlazo, concederPlazo, concederPlazoEvaluacion, rechazarSolicitudPlazo, solicitarPlazo, solicitarPlazoEvaluacion } from "@/lib/actividades/plazos-api"
import { mensajeErrorPlazo, motivoPlazoValido, validarSolicitudPlazo, validarSolicitudPlazoEvaluacion, type DatosSolicitudPlazo } from "@/lib/actividades/plazos"
import { idValido, type ModalidadApi } from "@/lib/actividades/tipos"
import type { Role } from "@/lib/types"

export type ResultadoPlazoAccion = { ok: true; avisos: string[] } | { ok: false; mensaje: string }

/** El tutor solicita y cancela las suyas; el administrador y el coordinador aprueban, rechazan y conceden. El backend vuelve a validar todo. */
const TUTOR: Role[] = ["tutor"]
const GESTION: Role[] = ["admin", "coordinador"]
const SIN_PERMISO = "Tu sesión no tiene permiso para esta operación."
const ID_INVALIDO: { ok: false; mensaje: string } = { ok: false, mensaje: "El elemento no es válido. Actualiza la página." }

async function rolPermitido(roles: Role[]): Promise<boolean> {
  const sesion = await leerSesion()
  return !!sesion && roles.includes(sesion.rolActivo)
}

function refrescar() {
  revalidatePath("/tutor/actividades/[asignaturaId]/[actividadId]", "page")
  revalidatePath("/cursos/[id]/actividades/[actividadId]", "page")
  revalidatePath("/tutor/evaluaciones/[asignaturaId]/[evaluacionId]", "page")
  revalidatePath("/cursos/[id]/evaluaciones/[evaluacionId]", "page")
  revalidatePath("/estudiante/evaluaciones")
  revalidatePath("/estudiante/evaluaciones/[evaluacionId]", "page")
  revalidatePath("/solicitudes-plazo")
  revalidatePath("/estudiante")
  revalidatePath("/estudiante/actividades")
  revalidatePath("/estudiante/actividades/[actividadId]", "page")
}

type Llamada = { ok: true; datos: { avisos: string[] } } | { ok: false; error: string; mensaje: string }

async function ejecutar(roles: Role[], operacion: () => Promise<Llamada>): Promise<ResultadoPlazoAccion> {
  if (!(await rolPermitido(roles))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorPlazo(r.error, r.mensaje) }
  refrescar()
  return { ok: true, avisos: r.datos.avisos }
}

/** Recorta y reenvía solo los campos conocidos: los argumentos de una acción de servidor no son de fiar. */
function limpiar(d: DatosSolicitudPlazo): DatosSolicitudPlazo {
  const ids = (x: unknown) => (Array.isArray(x) ? x.filter(idValido) : undefined)
  const matriculaIds = ids(d.matriculaIds)
  const grupoIds = ids(d.grupoIds)
  const plazo = d.tipo === "tiempo" ? { minutosAdicionales: d.minutosAdicionales } : { nuevaFecha: d.nuevaFecha }
  return { tipo: d.tipo, alcance: d.alcance, ...(matriculaIds?.length ? { matriculaIds } : {}), ...(grupoIds?.length ? { grupoIds } : {}), ...plazo, motivo: d.motivo.trim() }
}

/** La modalidad la confirma la pantalla; el backend decide si los destinatarios corresponden a la actividad. */
const modalidadDe = (d: DatosSolicitudPlazo): ModalidadApi => (d && Array.isArray(d.grupoIds) && d.grupoIds.length ? "grupal" : "individual")

/** D-168: el tutor pide una extensión o reapertura; no cambia ningún plazo hasta que se apruebe. */
export async function solicitarPlazoAction(actividadId: string, datos: DatosSolicitudPlazo): Promise<ResultadoPlazoAccion> {
  if (!idValido(actividadId)) return ID_INVALIDO
  const problema = validarSolicitudPlazo(datos, modalidadDe(datos))
  if (problema) return { ok: false, mensaje: problema }
  return ejecutar(TUTOR, () => solicitarPlazo(actividadId, limpiar(datos)))
}

/** Concesión directa del coordinador o administrador (D-168, D-180). */
export async function concederPlazoAction(actividadId: string, datos: DatosSolicitudPlazo): Promise<ResultadoPlazoAccion> {
  if (!idValido(actividadId)) return ID_INVALIDO
  const problema = validarSolicitudPlazo(datos, modalidadDe(datos))
  if (problema) return { ok: false, mensaje: problema }
  return ejecutar(GESTION, () => concederPlazo(actividadId, limpiar(datos)))
}

/** D-245…D-261: lo mismo para evaluaciones (solo estudiantes; incluye «Más tiempo»). */
export async function solicitarPlazoEvaluacionAction(evaluacionId: string, datos: DatosSolicitudPlazo): Promise<ResultadoPlazoAccion> {
  if (!idValido(evaluacionId)) return ID_INVALIDO
  const problema = validarSolicitudPlazoEvaluacion(datos)
  if (problema) return { ok: false, mensaje: problema }
  return ejecutar(TUTOR, () => solicitarPlazoEvaluacion(evaluacionId, limpiar(datos)))
}

export async function concederPlazoEvaluacionAction(evaluacionId: string, datos: DatosSolicitudPlazo): Promise<ResultadoPlazoAccion> {
  if (!idValido(evaluacionId)) return ID_INVALIDO
  const problema = validarSolicitudPlazoEvaluacion(datos)
  if (problema) return { ok: false, mensaje: problema }
  return ejecutar(GESTION, () => concederPlazoEvaluacion(evaluacionId, limpiar(datos)))
}

export async function cancelarSolicitudPlazoAction(solicitudId: string): Promise<ResultadoPlazoAccion> {
  if (!idValido(solicitudId)) return ID_INVALIDO
  return ejecutar(TUTOR, () => cancelarSolicitudPlazo(solicitudId))
}

/** D-174: se aprueba tal cual se pidió; el motivo es opcional. */
export async function aprobarSolicitudPlazoAction(solicitudId: string, motivo: string | null): Promise<ResultadoPlazoAccion> {
  if (!idValido(solicitudId)) return ID_INVALIDO
  const limpio = typeof motivo === "string" ? motivo.trim() : ""
  if (limpio && !motivoPlazoValido(limpio)) return { ok: false, mensaje: mensajeErrorPlazo("motivo-obligatorio", "") }
  return ejecutar(GESTION, () => aprobarSolicitudPlazo(solicitudId, limpio || undefined))
}

/** El motivo del rechazo es obligatorio. */
export async function rechazarSolicitudPlazoAction(solicitudId: string, motivo: string): Promise<ResultadoPlazoAccion> {
  if (!idValido(solicitudId)) return ID_INVALIDO
  if (!motivoPlazoValido(motivo)) return { ok: false, mensaje: mensajeErrorPlazo("motivo-obligatorio", "") }
  return ejecutar(GESTION, () => rechazarSolicitudPlazo(solicitudId, motivo.trim()))
}
