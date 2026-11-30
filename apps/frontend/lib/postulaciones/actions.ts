"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import type { ResultadoApi } from "@/lib/api/servidor"
import { leerSesion } from "@/lib/auth/session"
import {
  crearPostulacion,
  descartarPostulacion,
  enviarPostulacion,
  noAdmitirPostulacion,
  obtenerPostulacion,
  quitarArchivo,
  reenviarCorreccion,
  revisarDocumento,
  solicitarCorreccion,
  subirArchivo,
  validarPostulacion,
  type PostulacionApi,
} from "@/lib/postulaciones/api"
import { TAMANO_MAXIMO_MB } from "@/lib/postulaciones/tipos"
import type { Role } from "@/lib/types"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }
export type ResultadoPostulacion = { ok: true; postulacion: PostulacionApi } | { ok: false; mensaje: string }

const POSTULANTE: Role[] = ["postulante"]
const REVISION: Role[] = ["admin", "coordinador"]

/** Experiencia de usuario: el backend vuelve a exigir el rol, la propiedad y el alcance del coordinador. */
async function permitido(roles: Role[]): Promise<boolean> {
  const sesion = await leerSesion()
  return Boolean(sesion?.cuenta.roles.some((r) => roles.includes(r)))
}

async function ejecutar(
  roles: Role[],
  operacion: () => Promise<ResultadoApi<{ postulacion: PostulacionApi }>>,
): Promise<ResultadoPostulacion> {
  if (!(await permitido(roles))) return { ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: r.estado === 413 ? `El archivo supera ${TAMANO_MAXIMO_MB} MB.` : r.mensaje }
  revalidatePath("/postulante/postulaciones")
  revalidatePath("/postulaciones")
  return { ok: true, postulacion: r.datos.postulacion }
}

// ------------------------------------------------------------------ postulante

/** «Postular» desde el catálogo: crea el borrador (o abre el que ya existe) y lleva a completarlo. */
export async function postularAction(convocatoriaId: string): Promise<ResultadoAccion> {
  const r = await ejecutar(POSTULANTE, () => crearPostulacion(convocatoriaId))
  if (!r.ok) return r
  redirect(`/postulante/postulaciones?p=${encodeURIComponent(r.postulacion.id)}`)
}

export async function subirArchivoAction(postulacionId: string, requisitoId: string, datos: FormData): Promise<ResultadoPostulacion> {
  const archivo = datos.get("archivo")
  if (!(archivo instanceof File) || archivo.size === 0) return { ok: false, mensaje: "Elige un archivo." }
  if (archivo.size > TAMANO_MAXIMO_MB * 1024 * 1024) return { ok: false, mensaje: `El archivo supera ${TAMANO_MAXIMO_MB} MB.` }
  return ejecutar(POSTULANTE, () => subirArchivo(postulacionId, requisitoId, archivo))
}

export async function quitarArchivoAction(postulacionId: string, archivoId: string): Promise<ResultadoPostulacion> {
  return ejecutar(POSTULANTE, () => quitarArchivo(postulacionId, archivoId))
}

export async function enviarPostulacionAction(postulacionId: string): Promise<ResultadoPostulacion> {
  return ejecutar(POSTULANTE, () => enviarPostulacion(postulacionId))
}

export async function reenviarCorreccionAction(postulacionId: string): Promise<ResultadoPostulacion> {
  return ejecutar(POSTULANTE, () => reenviarCorreccion(postulacionId))
}

export async function descartarPostulacionAction(postulacionId: string): Promise<ResultadoAccion> {
  if (!(await permitido(POSTULANTE))) return { ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." }
  const r = await descartarPostulacion(postulacionId)
  if (!r.ok) return { ok: false, mensaje: r.mensaje }
  revalidatePath("/postulante/postulaciones")
  return { ok: true }
}

// ------------------------------------------------------------------ revisión

export async function obtenerPostulacionAction(postulacionId: string): Promise<ResultadoPostulacion> {
  return ejecutar(REVISION, () => obtenerPostulacion(postulacionId))
}

export async function revisarDocumentoAction(
  postulacionId: string,
  documentoId: string,
  resultado: "aprobado" | "rechazado",
  observacion: string,
): Promise<ResultadoPostulacion> {
  if (resultado === "rechazado" && !observacion.trim()) return { ok: false, mensaje: "Escribe por qué se rechaza el documento." }
  return ejecutar(REVISION, () => revisarDocumento(postulacionId, documentoId, resultado, observacion.trim().slice(0, 1000) || undefined))
}

export async function solicitarCorreccionAction(postulacionId: string, documentoIds: string[], motivo: string): Promise<ResultadoPostulacion> {
  if (!documentoIds.length) return { ok: false, mensaje: "Elige al menos un documento para corregir." }
  if (motivo.trim().length < 3) return { ok: false, mensaje: "Escribe qué debe corregir." }
  return ejecutar(REVISION, () => solicitarCorreccion(postulacionId, documentoIds, motivo.trim().slice(0, 1000)))
}

export async function validarPostulacionAction(postulacionId: string): Promise<ResultadoPostulacion> {
  return ejecutar(REVISION, () => validarPostulacion(postulacionId))
}

export async function noAdmitirPostulacionAction(postulacionId: string, motivo: string): Promise<ResultadoPostulacion> {
  if (motivo.trim().length < 3) return { ok: false, mensaje: "Escribe el motivo." }
  return ejecutar(REVISION, () => noAdmitirPostulacion(postulacionId, motivo.trim().slice(0, 500)))
}
