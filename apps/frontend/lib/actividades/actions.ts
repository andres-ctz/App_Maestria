"use server"

import { LOCALE } from "@/lib/config/region"
import { revalidatePath } from "next/cache"
import type { ResultadoApi } from "@/lib/api/servidor"
import { leerSesion } from "@/lib/auth/session"
import {
  ajustarIntegrante,
  calificarEntrega,
  cambiarEstadoActividad,
  crearActividad,
  editarActividad,
  idValido,
  mensajeErrorActividad,
  motivoValido,
  MAX_RETROALIMENTACION,
  notaValida,
  penalizarEntrega,
  publicarCalificaciones,
  quitarAdjunto,
  quitarArchivoRetroalimentacion,
  registrarSinEntrega,
  validarDatosActividad,
  verEntrega,
  type AccionActividad,
  type DatosActividad,
  type DetalleEntregaApi,
} from "@/lib/actividades/api"
import type { Role } from "@/lib/types"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }
export type ResultadoCrear = { ok: true; actividadId: string } | { ok: false; mensaje: string }
export type ResultadoEntrega = { ok: true; entrega: DetalleEntregaApi["entrega"] } | { ok: false; mensaje: string }

/** Gestionan las actividades solo los tutores (D-133); el backend vuelve a validar alcance, estado del curso y reglas. */
const TUTOR: Role[] = ["tutor"]
const VER_ENTREGAS: Role[] = ["tutor", "admin", "coordinador"]
const SIN_PERMISO = "Tu sesión no tiene permiso para esta operación."
const ID_INVALIDO: { ok: false; mensaje: string } = { ok: false, mensaje: "El elemento no es válido. Actualiza la página." }

async function rolActivo(roles: Role[]): Promise<Role | null> {
  const sesion = await leerSesion()
  return sesion && roles.includes(sesion.rolActivo) ? sesion.rolActivo : null
}

function refrescar() {
  revalidatePath("/tutor/actividades")
  revalidatePath("/tutor/actividades/[asignaturaId]", "page")
  revalidatePath("/tutor/actividades/[asignaturaId]/[actividadId]", "page")
  revalidatePath("/estudiante")
  revalidatePath("/estudiante/actividades")
  revalidatePath("/cursos/[id]", "page")
}

async function ejecutar(operacion: () => Promise<ResultadoApi<unknown>>): Promise<ResultadoAccion> {
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorActividad(r.error, r.mensaje) }
  refrescar()
  return { ok: true }
}

/**
 * Normaliza lo que llega del cliente: los argumentos de una acción de servidor no son de fiar. Los textos se recortan, lo vacío
 * se envía como `null` (PUT reemplaza: lo que no se envía se quita) y solo se reenvían los campos conocidos.
 */
function limpiarDatos(d: DatosActividad): DatosActividad {
  const texto = (t: unknown) => (typeof t === "string" ? t.trim() : "") || null
  const motivo = texto(d.motivo)
  return {
    titulo: d.titulo.trim(),
    descripcion: texto(d.descripcion),
    instrucciones: texto(d.instrucciones),
    fechaPublicacion: d.fechaPublicacion,
    fechaVencimiento: d.fechaVencimiento,
    intentosMaximos: d.intentosMaximos,
    modalidad: d.modalidad,
    conjuntoId: d.modalidad === "grupal" ? d.conjuntoId : null,
    ...(motivo ? { motivo } : {}),
  }
}

export async function crearActividadAction(asignaturaId: string, datos: DatosActividad): Promise<ResultadoCrear> {
  if (!idValido(asignaturaId)) return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const problema = validarDatosActividad(datos, false)
  if (problema) return { ok: false, mensaje: problema }
  const r = await crearActividad(asignaturaId, limpiarDatos(datos))
  if (!r.ok) return { ok: false, mensaje: mensajeErrorActividad(r.error, r.mensaje) }
  refrescar()
  return { ok: true, actividadId: r.datos.actividad.id }
}

/** `exigirMotivo` lo decide la pantalla con `permisos.motivoObligatorio`; el backend lo vuelve a exigir. */
export async function editarActividadAction(actividadId: string, datos: DatosActividad, exigirMotivo: boolean): Promise<ResultadoAccion> {
  if (!idValido(actividadId)) return ID_INVALIDO
  const problema = validarDatosActividad(datos, exigirMotivo === true)
  if (problema) return { ok: false, mensaje: problema }
  return ejecutar(() => editarActividad(actividadId, limpiarDatos(datos)))
}

const accionValida = (a: unknown): a is AccionActividad => a === "publicar" || a === "retirar" || a === "borrar"

/** Publicar, retirar la publicación (con motivo, D-156) o borrar un borrador. */
export async function cambiarEstadoActividadAction(actividadId: string, accion: AccionActividad, motivo?: string): Promise<ResultadoAccion> {
  if (!idValido(actividadId) || !accionValida(accion)) return ID_INVALIDO
  if (accion === "retirar" && !motivoValido(motivo)) return { ok: false, mensaje: mensajeErrorActividad("motivo-obligatorio", "") }
  return ejecutar(() => cambiarEstadoActividad(actividadId, accion, accion === "retirar" ? (motivo as string).trim() : undefined))
}

export async function quitarAdjuntoAction(actividadId: string, archivoId: string, motivo: string | null, exigirMotivo: boolean): Promise<ResultadoAccion> {
  if (!idValido(actividadId) || !idValido(archivoId)) return ID_INVALIDO
  const limpio = typeof motivo === "string" ? motivo.trim() : ""
  if ((exigirMotivo === true || limpio) && !motivoValido(limpio)) return { ok: false, mensaje: mensajeErrorActividad("motivo-obligatorio", "") }
  return ejecutar(() => quitarAdjunto(actividadId, archivoId, limpio || undefined))
}

/** Detalle de una entrega para el diálogo: lo piden el tutor, el administrador y el coordinador (el backend filtra por alcance). */
export async function cargarEntregaAction(entregaId: string): Promise<ResultadoEntrega> {
  if (!idValido(entregaId)) return ID_INVALIDO
  const rol = await rolActivo(VER_ENTREGAS)
  if (!rol) return { ok: false, mensaje: SIN_PERMISO }
  const r = await verEntrega(entregaId, rol === "tutor")
  if (!r.ok) return { ok: false, mensaje: mensajeErrorActividad(r.error, r.mensaje) }
  return { ok: true, entrega: r.datos.entrega }
}

// ------------------------------------------------------------------ calificación (fase B, D-160…D-167)

function refrescarCalificaciones() {
  refrescar()
  revalidatePath("/tutor/por-revisar")
}

/** Tras una escritura sobre una entrega se devuelve el detalle actualizado, para que el diálogo muestre el resultado sin cerrarse. */
async function escribirEnEntrega(entregaId: string, operacion: () => Promise<ResultadoApi<unknown>>): Promise<ResultadoEntrega> {
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorActividad(r.error, r.mensaje) }
  refrescarCalificaciones()
  const d = await verEntrega(entregaId, true)
  if (!d.ok) return { ok: false, mensaje: mensajeErrorActividad(d.error, d.mensaje) }
  return { ok: true, entrega: d.datos.entrega }
}

const textoLimpio = (t: unknown) => (typeof t === "string" ? t.trim() : "")

/** Califica o modifica la calificación (D-161, D-164): el backend exige el motivo cuando corresponde. */
export async function calificarAction(entregaId: string, datos: { intentoId: string; nota: number; retroalimentacion: string | null; motivo: string | null }): Promise<ResultadoEntrega> {
  if (!idValido(entregaId) || !datos || !idValido(datos.intentoId)) return ID_INVALIDO
  if (!notaValida(datos.nota)) return { ok: false, mensaje: mensajeErrorActividad("nota-invalida", "") }
  const retro = textoLimpio(datos.retroalimentacion)
  if (retro.length > MAX_RETROALIMENTACION) return { ok: false, mensaje: `La retroalimentación admite hasta ${MAX_RETROALIMENTACION.toLocaleString(LOCALE)} caracteres.` }
  const motivo = textoLimpio(datos.motivo)
  if (motivo && !motivoValido(motivo)) return { ok: false, mensaje: mensajeErrorActividad("motivo-obligatorio", "") }
  return escribirEnEntrega(entregaId, () => calificarEntrega(entregaId, { intentoId: datos.intentoId, nota: datos.nota, retroalimentacion: retro || null, ...(motivo ? { motivo } : {}) }))
}

/** §10.6: penalización en puntos con motivo; 0 la quita. */
export async function penalizarAction(entregaId: string, puntos: number, motivo: string): Promise<ResultadoEntrega> {
  if (!idValido(entregaId)) return ID_INVALIDO
  if (!notaValida(puntos)) return { ok: false, mensaje: mensajeErrorActividad("penalizacion-invalida", "") }
  if (!motivoValido(motivo)) return { ok: false, mensaje: mensajeErrorActividad("motivo-obligatorio", "") }
  return escribirEnEntrega(entregaId, () => penalizarEntrega(entregaId, puntos, motivo.trim()))
}

/** D-167: nota individual con justificación; `null` quita el ajuste. */
export async function ajustarAction(entregaId: string, matriculaId: string, nota: number | null, justificacion: string): Promise<ResultadoEntrega> {
  if (!idValido(entregaId) || !idValido(matriculaId)) return ID_INVALIDO
  if (nota !== null && !notaValida(nota)) return { ok: false, mensaje: mensajeErrorActividad("nota-invalida", "") }
  if (!motivoValido(justificacion)) return { ok: false, mensaje: "Escribe la justificación (de 3 a 500 caracteres)." }
  return escribirEnEntrega(entregaId, () => ajustarIntegrante(entregaId, matriculaId, nota, justificacion.trim()))
}

export async function quitarArchivoRetroalimentacionAction(entregaId: string, archivoId: string, motivo: string | null, exigirMotivo: boolean): Promise<ResultadoEntrega> {
  if (!idValido(entregaId) || !idValido(archivoId)) return ID_INVALIDO
  const limpio = textoLimpio(motivo)
  if ((exigirMotivo === true || limpio) && !motivoValido(limpio)) return { ok: false, mensaje: mensajeErrorActividad("motivo-obligatorio", "") }
  return escribirEnEntrega(entregaId, () => quitarArchivoRetroalimentacion(entregaId, archivoId, limpio || undefined))
}

export type ResultadoSinEntrega = { ok: true; registradas: number; omitidas: number } | { ok: false; mensaje: string }

/** D-162: «Sin entrega» a todos los que faltan o a un sujeto. */
export async function registrarSinEntregaAction(actividadId: string, sujeto: { todos: true } | { matriculaId: string } | { grupoId: string }): Promise<ResultadoSinEntrega> {
  if (!idValido(actividadId) || !sujeto || typeof sujeto !== "object") return ID_INVALIDO
  let limpio: { todos: true } | { matriculaId: string } | { grupoId: string }
  if ("todos" in sujeto && sujeto.todos === true) limpio = { todos: true }
  else if ("matriculaId" in sujeto && idValido(sujeto.matriculaId)) limpio = { matriculaId: sujeto.matriculaId }
  else if ("grupoId" in sujeto && idValido(sujeto.grupoId)) limpio = { grupoId: sujeto.grupoId }
  else return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await registrarSinEntrega(actividadId, limpio)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorActividad(r.error, r.mensaje) }
  refrescarCalificaciones()
  const datos = r.datos as { registradas?: number; omitidas?: number }
  return { ok: true, registradas: Number(datos.registradas ?? 0), omitidas: Number(datos.omitidas ?? 0) }
}

/** D-161: publica las calificaciones de la actividad (no se retira). */
export async function publicarCalificacionesAction(actividadId: string): Promise<ResultadoAccion> {
  if (!idValido(actividadId)) return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await publicarCalificaciones(actividadId)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorActividad(r.error, r.mensaje) }
  refrescarCalificaciones()
  return { ok: true }
}
