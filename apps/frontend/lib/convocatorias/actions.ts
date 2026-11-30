"use server"

import { revalidatePath } from "next/cache"
import type { ResultadoApi } from "@/lib/api/servidor"
import { leerSesion } from "@/lib/auth/session"
import {
  agregarRequisito,
  cambiarEstadoConvocatoria,
  cambiarEstadoTipoDocumento,
  duplicarConvocatoria,
  editarRequisito,
  guardarConvocatoria,
  guardarTipoDocumento,
  quitarRequisito,
  type DatosConvocatoria,
  type DatosRequisito,
  type Transicion,
} from "@/lib/convocatorias/api"
import type { EstadoCatalogo } from "@/lib/institucional/tipos"
import type { Role } from "@/lib/types"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }

const RUTAS = ["/convocatorias", "/tipos-documento", "/catalogo"]
const GESTION: Role[] = ["admin", "coordinador"]

/**
 * Comprobación de experiencia de usuario: el backend vuelve a exigir el rol, el alcance del
 * coordinador (sus programas) y las reglas de cada estado (D-026, D-036).
 */
async function ejecutar(operacion: () => Promise<ResultadoApi<unknown>>, roles: Role[] = GESTION): Promise<ResultadoAccion> {
  const sesion = await leerSesion()
  if (!sesion?.cuenta.roles.some((r) => roles.includes(r))) return { ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: r.mensaje }
  for (const ruta of RUTAS) revalidatePath(ruta)
  return { ok: true }
}

const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim()
const opcional = (v: FormDataEntryValue | null) => texto(v) || null

export async function guardarConvocatoriaAction(convocatoriaId: string | undefined, datos: FormData): Promise<ResultadoAccion> {
  const d: DatosConvocatoria = {
    nombre: texto(datos.get("nombre")),
    descripcion: opcional(datos.get("descripcion")),
    informacionPublica: opcional(datos.get("informacionPublica")),
    programaId: texto(datos.get("programaId")),
    periodoId: texto(datos.get("periodoId")),
    aperturaPostulaciones: opcional(datos.get("aperturaPostulaciones")),
    cierrePostulaciones: opcional(datos.get("cierrePostulaciones")),
    fechaInicio: opcional(datos.get("fechaInicio")),
    fechaFin: opcional(datos.get("fechaFin")),
    cupos: Number(texto(datos.get("cupos"))),
    diasRevision: Number(texto(datos.get("diasRevision")) || "7"),
  }
  if (!d.nombre || !d.programaId || !d.periodoId) return { ok: false, mensaje: "Escribe el nombre y elige el programa y el período." }
  if (!Number.isInteger(d.cupos) || d.cupos < 1) return { ok: false, mensaje: "Los cupos deben ser un número entero mayor que cero." }
  if (!Number.isInteger(d.diasRevision) || d.diasRevision < 0 || d.diasRevision > 90) {
    return { ok: false, mensaje: "El período adicional de revisión admite de 0 a 90 días." }
  }
  return ejecutar(() => guardarConvocatoria(d, convocatoriaId))
}

/** Suspender, reanudar y cancelar son solo del administrador (D-036); el backend lo vuelve a exigir. */
export async function cambiarEstadoConvocatoriaAction(convocatoriaId: string, transicion: Transicion, motivo: string): Promise<ResultadoAccion> {
  const soloAdmin = transicion === "suspender" || transicion === "reanudar" || transicion === "cancelar"
  if ((transicion === "suspender" || transicion === "cancelar") && motivo.trim().length < 3) return { ok: false, mensaje: "Escribe el motivo." }
  return ejecutar(() => cambiarEstadoConvocatoria(convocatoriaId, transicion, motivo.trim().slice(0, 500) || undefined), soloAdmin ? ["admin"] : GESTION)
}

export async function duplicarConvocatoriaAction(convocatoriaId: string): Promise<ResultadoAccion> {
  return ejecutar(() => duplicarConvocatoria(convocatoriaId), ["admin"])
}

export async function agregarRequisitoAction(convocatoriaId: string, datos: DatosRequisito): Promise<ResultadoAccion> {
  if (!datos.tipoDocumentoId) return { ok: false, mensaje: "Elige el tipo de documento." }
  return ejecutar(() => agregarRequisito(convocatoriaId, { ...datos, indicaciones: datos.indicaciones?.trim() || null }))
}

export async function editarRequisitoAction(convocatoriaId: string, requisitoId: string, datos: DatosRequisito): Promise<ResultadoAccion> {
  const { obligatorio, variosArchivos, indicaciones } = datos
  return ejecutar(() => editarRequisito(convocatoriaId, requisitoId, { obligatorio, variosArchivos, indicaciones: indicaciones?.trim() || null }))
}

export async function quitarRequisitoAction(convocatoriaId: string, requisitoId: string): Promise<ResultadoAccion> {
  return ejecutar(() => quitarRequisito(convocatoriaId, requisitoId))
}

export async function guardarTipoDocumentoAction(tipoId: string | undefined, datos: FormData): Promise<ResultadoAccion> {
  const d = { codigo: texto(datos.get("codigo")), nombre: texto(datos.get("nombre")), descripcion: opcional(datos.get("descripcion")) }
  if (!d.codigo || !d.nombre) return { ok: false, mensaje: "Escribe el código y el nombre." }
  return ejecutar(() => guardarTipoDocumento(d, tipoId), ["admin"])
}

export async function cambiarEstadoTipoDocumentoAction(tipoId: string, estado: EstadoCatalogo, motivo: string): Promise<ResultadoAccion> {
  return ejecutar(() => cambiarEstadoTipoDocumento(tipoId, estado, motivo.trim().slice(0, 500) || undefined), ["admin"])
}
