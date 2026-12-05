"use server"

import { revalidatePath } from "next/cache"
import type { ResultadoApi } from "@/lib/api/servidor"
import { leerSesion } from "@/lib/auth/session"
import {
  actualizarVersionDePregunta,
  archivarPregunta,
  avanzarIntento,
  bancoDeAsignatura,
  calificarEstudiante,
  cambiarEstadoEvaluacion,
  copiarPreguntas,
  crearEvaluacion,
  crearPregunta,
  crearTema,
  definirPreguntasDeEvaluacion,
  editarEvaluacion,
  editarPregunta,
  editarTema,
  enviarIntento,
  guardarRespuesta,
  guardarTextoRespuesta,
  idValido,
  invalidarEvaluacion,
  iniciarIntento,
  intentoCerrado,
  MAX_TEMA,
  MAX_PUNTOS,
  MAX_TEXTO_LARGA,
  mensajeErrorEvaluacion,
  motivoValido,
  publicarCalificacionesDeEvaluacion,
  puntuarPregunta,
  quitarAdjuntoDeRespuesta,
  quitarArchivoDeCalificacion,
  registrarNoRendida,
  validarCalificacionEvaluacion,
  validarDatosEvaluacion,
  validarMotivoInvalidacion,
  validarPregunta,
  validarElementosEvaluacion,
  validarPuntuacion,
  verCalificacionDeEstudiante,
  verMiIntento,
  verPregunta,
  type AccionEvaluacion,
  type AdjuntoEstudianteApi,
  type BancoApi,
  type CalificacionEvaluacionDetalleApi,
  type DatosCalificacionEvaluacion,
  type DatosEvaluacion,
  type DatosPregunta,
  type DatosPuntuacion,
  type ElementoEvaluacion,
  type IntentoDetalleTutorApi,
  type PreguntaApi,
  type ResultadoEnvioApi,
  type VistaIntentoApi,
} from "@/lib/evaluaciones/api"
import type { Role } from "@/lib/types"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }
export type ResultadoCrear = { ok: true; evaluacionId: string } | { ok: false; mensaje: string }
export type ResultadoPregunta = { ok: true; pregunta: PreguntaApi } | { ok: false; mensaje: string }

/** Gestionan el banco y las evaluaciones solo los tutores (D-182); el backend vuelve a validar alcance, estado del curso y reglas. */
const TUTOR: Role[] = ["tutor"]
const ESTUDIANTE: Role[] = ["postulante"]
const SIN_PERMISO = "Tu sesión no tiene permiso para esta operación."
const ID_INVALIDO: { ok: false; mensaje: string } = { ok: false, mensaje: "El elemento no es válido. Actualiza la página." }

async function rolActivo(roles: Role[]): Promise<Role | null> {
  const sesion = await leerSesion()
  return sesion && roles.includes(sesion.rolActivo) ? sesion.rolActivo : null
}

function refrescar() {
  revalidatePath("/tutor/evaluaciones")
  revalidatePath("/tutor/evaluaciones/[asignaturaId]", "page")
  revalidatePath("/tutor/evaluaciones/[asignaturaId]/banco", "page")
  revalidatePath("/tutor/evaluaciones/[asignaturaId]/[evaluacionId]", "page")
  revalidatePath("/tutor/evaluaciones/[asignaturaId]/[evaluacionId]/intentos/[intentoId]", "page")
  revalidatePath("/tutor/por-revisar")
  revalidatePath("/estudiante/evaluaciones")
  revalidatePath("/estudiante/evaluaciones/[evaluacionId]", "page")
  revalidatePath("/cursos/[id]/evaluaciones", "page")
  revalidatePath("/cursos/[id]/evaluaciones/[evaluacionId]", "page")
}

async function ejecutar(operacion: () => Promise<ResultadoApi<unknown>>): Promise<ResultadoAccion> {
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorEvaluacion(r.error, r.mensaje) }
  refrescar()
  return { ok: true }
}

const texto = (t: unknown) => (typeof t === "string" ? t.trim() : "") || null

/** Normaliza lo que llega del cliente: los argumentos de una acción de servidor no son de fiar. Solo se reenvían los campos conocidos. */
function limpiarEvaluacion(d: DatosEvaluacion): DatosEvaluacion {
  const motivo = texto(d.motivo)
  return {
    titulo: d.titulo.trim(),
    instrucciones: texto(d.instrucciones),
    fechaPublicacion: d.fechaPublicacion,
    fechaApertura: d.fechaApertura,
    fechaCierre: d.fechaCierre,
    duracionMinutos: d.duracionMinutos,
    intentosMaximos: d.intentosMaximos,
    navegacion: d.navegacion,
    ordenAleatorioPreguntas: d.ordenAleatorioPreguntas,
    ordenAleatorioOpciones: d.ordenAleatorioOpciones,
    verRespuestas: d.verRespuestas,
    verAciertos: d.verAciertos,
    verCorrectas: d.verCorrectas,
    ...(motivo ? { motivo } : {}),
  }
}

// ------------------------------------------------------------------ tutor: evaluaciones
export async function crearEvaluacionAction(asignaturaId: string, datos: DatosEvaluacion): Promise<ResultadoCrear> {
  if (!idValido(asignaturaId)) return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const problema = validarDatosEvaluacion(datos, false)
  if (problema) return { ok: false, mensaje: problema }
  // D-253: el enlace con la evaluación invalidada solo se reenvía si es un id válido.
  const sustituyeAId = datos.sustituyeAId !== undefined && idValido(datos.sustituyeAId) ? datos.sustituyeAId : undefined
  if (datos.sustituyeAId !== undefined && !sustituyeAId) return ID_INVALIDO
  const r = await crearEvaluacion(asignaturaId, { ...limpiarEvaluacion(datos), ...(sustituyeAId ? { sustituyeAId } : {}) })
  if (!r.ok) return { ok: false, mensaje: mensajeErrorEvaluacion(r.error, r.mensaje) }
  refrescar()
  return { ok: true, evaluacionId: r.datos.evaluacion.id }
}

/** `exigirMotivo` lo decide la pantalla con `permisos.motivoObligatorio`; el backend lo vuelve a exigir. */
export async function editarEvaluacionAction(evaluacionId: string, datos: DatosEvaluacion, exigirMotivo: boolean): Promise<ResultadoAccion> {
  if (!idValido(evaluacionId)) return ID_INVALIDO
  const problema = validarDatosEvaluacion(datos, exigirMotivo === true)
  if (problema) return { ok: false, mensaje: problema }
  return ejecutar(() => editarEvaluacion(evaluacionId, limpiarEvaluacion(datos)))
}

export async function definirPreguntasAction(evaluacionId: string, elementos: ElementoEvaluacion[], motivo: string | null, exigirMotivo: boolean): Promise<ResultadoAccion> {
  if (!idValido(evaluacionId)) return ID_INVALIDO
  const problema = validarElementosEvaluacion(elementos, exigirMotivo === true, motivo)
  if (problema) return { ok: false, mensaje: problema }
  // Solo se reenvían los campos conocidos de cada elemento.
  const limpias = elementos.map((e): ElementoEvaluacion => {
    if (e.tipo === "pregunta") return { tipo: "pregunta", preguntaId: e.preguntaId, puntos: e.puntos, obligatoria: e.obligatoria === true }
    const nombre = texto(e.nombre)
    return {
      tipo: "grupo",
      ...(nombre ? { nombre } : {}),
      ...(e.temaId ? { temaId: e.temaId } : {}),
      ...(e.preguntaIds ? { preguntaIds: [...e.preguntaIds] } : {}),
      cantidad: e.cantidad,
      puntos: e.puntos,
      obligatoria: e.obligatoria === true,
    }
  })
  const m = texto(motivo)
  return ejecutar(() => definirPreguntasDeEvaluacion(evaluacionId, limpias, m ?? undefined))
}

export async function actualizarVersionAction(evaluacionId: string, preguntaEvaluacionId: string, motivo: string | null, exigirMotivo: boolean): Promise<ResultadoAccion> {
  if (!idValido(evaluacionId) || !idValido(preguntaEvaluacionId)) return ID_INVALIDO
  const m = texto(motivo)
  if ((exigirMotivo === true || m) && !motivoValido(m)) return { ok: false, mensaje: mensajeErrorEvaluacion("motivo-obligatorio", "") }
  return ejecutar(() => actualizarVersionDePregunta(evaluacionId, preguntaEvaluacionId, m ?? undefined))
}

const accionValida = (a: unknown): a is AccionEvaluacion => a === "publicar" || a === "retirar" || a === "borrar"

/** Publicar, retirar la publicación (con motivo) o borrar un borrador. */
export async function cambiarEstadoEvaluacionAction(evaluacionId: string, accion: AccionEvaluacion, motivo?: string): Promise<ResultadoAccion> {
  if (!idValido(evaluacionId) || !accionValida(accion)) return ID_INVALIDO
  if (accion === "retirar" && !motivoValido(motivo)) return { ok: false, mensaje: mensajeErrorEvaluacion("motivo-obligatorio", "") }
  return ejecutar(() => cambiarEstadoEvaluacion(evaluacionId, accion, accion === "retirar" ? (motivo as string).trim() : undefined))
}

/** D-250…D-252: invalida la evaluación (irreversible). El motivo es obligatorio. */
export async function invalidarEvaluacionAction(evaluacionId: string, motivo: string): Promise<ResultadoAccion> {
  if (!idValido(evaluacionId)) return ID_INVALIDO
  const problema = validarMotivoInvalidacion(motivo)
  if (problema) return { ok: false, mensaje: problema }
  return ejecutar(() => invalidarEvaluacion(evaluacionId, motivo.trim()))
}

// ------------------------------------------------------------------ tutor: revisión y calificación (fase B)
export type ResultadoPuntuacion = { ok: true; intento: IntentoDetalleTutorApi } | { ok: false; mensaje: string }
export type ResultadoCalificacion = { ok: true; calificacion: CalificacionEvaluacionDetalleApi } | { ok: false; mensaje: string }

/**
 * Puntos manuales de una pregunta (D-199). `maximo` son los puntos de la pregunta y `exigirMotivo` lo decide la pantalla con
 * `exigeMotivoPuntuacion`; el backend vuelve a comprobar ambos.
 */
export async function puntuarPreguntaAction(intentoId: string, preguntaIntentoId: string, datos: DatosPuntuacion, maximo: number, exigirMotivo: boolean): Promise<ResultadoPuntuacion> {
  if (!idValido(intentoId) || !idValido(preguntaIntentoId) || typeof maximo !== "number" || !(maximo > 0 && maximo <= MAX_PUNTOS)) return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const problema = validarPuntuacion(datos, maximo, exigirMotivo === true)
  if (problema) return { ok: false, mensaje: problema }
  const motivo = texto(datos.motivo)
  const r = await puntuarPregunta(intentoId, preguntaIntentoId, { puntos: datos.puntos, comentario: texto(datos.comentario), ...(motivo ? { motivo } : {}) })
  if (!r.ok) return { ok: false, mensaje: mensajeErrorEvaluacion(r.error, r.mensaje) }
  refrescar()
  return { ok: true, intento: r.datos.intento }
}

/** D-198: confirma el intento que cuenta y la retroalimentación general. `exigirMotivo`: cambia el intento o ya se publicó (D-197). */
export async function calificarEstudianteAction(evaluacionId: string, matriculaId: string, datos: DatosCalificacionEvaluacion, exigirMotivo: boolean): Promise<ResultadoCalificacion> {
  if (!idValido(evaluacionId) || !idValido(matriculaId)) return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const problema = validarCalificacionEvaluacion(datos, exigirMotivo === true)
  if (problema) return { ok: false, mensaje: problema }
  const motivo = texto(datos.motivo)
  const r = await calificarEstudiante(evaluacionId, matriculaId, { intentoId: datos.intentoId, retroalimentacion: texto(datos.retroalimentacion), ...(motivo ? { motivo } : {}) })
  if (!r.ok) return { ok: false, mensaje: mensajeErrorEvaluacion(r.error, r.mensaje) }
  refrescar()
  return { ok: true, calificacion: r.datos.calificacion }
}

/** D-216: «No rendida» a un estudiante o a todos los que no rindieron; con las calificaciones publicadas pide motivo (D-197). */
export async function registrarNoRendidaAction(evaluacionId: string, sujeto: { todos: true } | { matriculaId: string }, motivo: string | null, exigirMotivo: boolean): Promise<ResultadoAccion & { registradas?: number; omitidas?: number }> {
  if (!idValido(evaluacionId)) return ID_INVALIDO
  const s = sujeto as Record<string, unknown> | null
  const todos = s?.todos === true
  if (todos === (s?.matriculaId !== undefined) || (!todos && !idValido(s?.matriculaId))) return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const m = texto(motivo)
  if ((exigirMotivo === true || m) && !motivoValido(m)) return { ok: false, mensaje: mensajeErrorEvaluacion("motivo-obligatorio", "") }
  const r = await registrarNoRendida(evaluacionId, todos ? { todos: true } : { matriculaId: s!.matriculaId as string }, m ?? undefined)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorEvaluacion(r.error, r.mensaje) }
  refrescar()
  return { ok: true, registradas: r.datos.registradas, omitidas: r.datos.omitidas }
}

/** D-197, D-212: publica todas las calificaciones a la vez (una sola vez). */
export const publicarCalificacionesEvaluacionAction = async (evaluacionId: string): Promise<ResultadoAccion> => {
  if (!idValido(evaluacionId)) return ID_INVALIDO
  return ejecutar(() => publicarCalificacionesDeEvaluacion(evaluacionId))
}

/** Quita un archivo de la retroalimentación (D-215); con las calificaciones publicadas el motivo es obligatorio. */
export async function quitarArchivoCalificacionAction(calificacionId: string, archivoId: string, motivo: string | null, exigirMotivo: boolean): Promise<ResultadoAccion> {
  if (!idValido(calificacionId) || !idValido(archivoId)) return ID_INVALIDO
  const m = texto(motivo)
  if ((exigirMotivo === true || m) && !motivoValido(m)) return { ok: false, mensaje: mensajeErrorEvaluacion("motivo-obligatorio", "") }
  return ejecutar(() => quitarArchivoDeCalificacion(calificacionId, archivoId, m ?? undefined))
}

/** Detalle (historial y archivos) de la calificación de un estudiante. Solo se llama si ya tiene calificación: si no, el backend da 404. */
export async function cargarCalificacionEstudianteAction(evaluacionId: string, matriculaId: string): Promise<ResultadoCalificacion> {
  if (!idValido(evaluacionId) || !idValido(matriculaId)) return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await verCalificacionDeEstudiante(evaluacionId, matriculaId, true)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorEvaluacion(r.error, r.mensaje) }
  return { ok: true, calificacion: r.datos.calificacion }
}

// ------------------------------------------------------------------ tutor: banco
/** Problema del nombre de un tema, o `null` si es válido. */
function problemaNombreTema(n: unknown): string | null {
  const t = typeof n === "string" ? n.trim() : ""
  if (!t) return "Escribe el nombre del tema."
  return t.length > MAX_TEMA ? `El tema admite hasta ${MAX_TEMA} caracteres.` : null
}

export async function crearTemaAction(asignaturaId: string, nombre: string): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId)) return ID_INVALIDO
  const problema = problemaNombreTema(nombre)
  if (problema) return { ok: false, mensaje: problema }
  return ejecutar(() => crearTema(asignaturaId, nombre.trim()))
}

export async function editarTemaAction(temaId: string, nombre: string): Promise<ResultadoAccion> {
  if (!idValido(temaId)) return ID_INVALIDO
  const problema = problemaNombreTema(nombre)
  if (problema) return { ok: false, mensaje: problema }
  return ejecutar(() => editarTema(temaId, nombre.trim()))
}

export async function guardarPreguntaAction(asignaturaId: string, preguntaId: string | null, datos: DatosPregunta): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId) || (preguntaId !== null && !idValido(preguntaId))) return ID_INVALIDO
  if (datos?.temaId != null && !idValido(datos.temaId)) return ID_INVALIDO
  const problema = validarPregunta(datos)
  if (problema) return { ok: false, mensaje: problema }
  return ejecutar(() => (preguntaId ? editarPregunta(preguntaId, datos) : crearPregunta(asignaturaId, datos)))
}

export async function archivarPreguntaAction(preguntaId: string): Promise<ResultadoAccion> {
  if (!idValido(preguntaId)) return ID_INVALIDO
  return ejecutar(() => archivarPregunta(preguntaId))
}

export async function copiarPreguntasAction(asignaturaDestinoId: string, preguntaIds: string[]): Promise<ResultadoAccion & { copiadas?: number }> {
  if (!idValido(asignaturaDestinoId) || !Array.isArray(preguntaIds) || preguntaIds.length === 0 || preguntaIds.length > 100 || !preguntaIds.every(idValido)) return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await copiarPreguntas(asignaturaDestinoId, preguntaIds)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorEvaluacion(r.error, r.mensaje) }
  refrescar()
  return { ok: true, copiadas: r.datos.copiadas?.length ?? 0 }
}

/** Detalle de una pregunta con todas sus versiones (para el diálogo de versiones). */
export async function cargarPreguntaAction(preguntaId: string): Promise<ResultadoPregunta> {
  if (!idValido(preguntaId)) return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await verPregunta(preguntaId)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorEvaluacion(r.error, r.mensaje) }
  return { ok: true, pregunta: r.datos.pregunta }
}

/** Banco de otra asignatura que el tutor alcanza (para copiar preguntas); el backend filtra por alcance. */
export async function cargarBancoAction(asignaturaId: string): Promise<{ ok: true; banco: BancoApi } | { ok: false; mensaje: string }> {
  if (!idValido(asignaturaId)) return ID_INVALIDO
  if (!(await rolActivo(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await bancoDeAsignatura(asignaturaId)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorEvaluacion(r.error, r.mensaje) }
  return { ok: true, banco: r.datos }
}

// ------------------------------------------------------------------ estudiante: rendición (D-192: el servidor decide la hora)
export type ResultadoIntento = { ok: true; vista: VistaIntentoApi } | { ok: false; mensaje: string; cerrado?: boolean }
export type ResultadoEnvio = { ok: true; envio: ResultadoEnvioApi } | { ok: false; mensaje: string; faltantes?: boolean; cerrado?: boolean }
/** `reintentable`: el fallo es del servicio o de la red (5xx); un 400/404/409 que no cierra el intento no se arregla repitiéndolo. */
export type ResultadoGuardado = { ok: true; ahora: string; respondida: boolean; guardadoEn: string } | { ok: false; mensaje: string; cerrado?: boolean; reintentable?: boolean; codigo?: string }

const sinPermisoEstudiante = async () => !(await rolActivo(ESTUDIANTE))

function falla(r: Extract<ResultadoApi<unknown>, { ok: false }>) {
  // En la rendición, `opciones-no-admitidas` no es el aviso del banco sobre verdadero o falso: se muestra el del servidor.
  return { ok: false as const, mensaje: r.error === "opciones-no-admitidas" ? r.mensaje : mensajeErrorEvaluacion(r.error, r.mensaje), cerrado: intentoCerrado(r.error), reintentable: r.estado >= 500 || r.estado === 429, codigo: r.error }
}

export async function iniciarIntentoAction(evaluacionId: string): Promise<{ ok: true; intentoId: string } | { ok: false; mensaje: string }> {
  if (!idValido(evaluacionId)) return ID_INVALIDO
  if (await sinPermisoEstudiante()) return { ok: false, mensaje: SIN_PERMISO }
  const r = await iniciarIntento(evaluacionId)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorEvaluacion(r.error, r.mensaje) }
  revalidatePath("/estudiante/evaluaciones")
  return { ok: true, intentoId: r.datos.intento.id }
}

/** Lee el intento (si ya venció, el backend lo cierra antes de devolverlo). */
export async function cargarIntentoAction(intentoId: string): Promise<ResultadoIntento> {
  if (!idValido(intentoId)) return ID_INVALIDO
  if (await sinPermisoEstudiante()) return { ok: false, mensaje: SIN_PERMISO }
  const r = await verMiIntento(intentoId)
  return r.ok ? { ok: true, vista: r.datos } : falla(r)
}

export async function guardarRespuestaAction(intentoId: string, preguntaIntentoId: string, opcionIds: string[]): Promise<ResultadoGuardado> {
  if (!idValido(intentoId) || !idValido(preguntaIntentoId) || !Array.isArray(opcionIds) || opcionIds.length > 10 || !opcionIds.every(idValido)) return ID_INVALIDO
  if (await sinPermisoEstudiante()) return { ok: false, mensaje: SIN_PERMISO }
  const r = await guardarRespuesta(intentoId, preguntaIntentoId, opcionIds)
  return r.ok ? { ok: true, ahora: r.datos.ahora, respondida: r.datos.respondida, guardadoEn: r.datos.guardadoEn.iso } : falla(r)
}

export async function avanzarIntentoAction(intentoId: string): Promise<ResultadoIntento> {
  if (!idValido(intentoId)) return ID_INVALIDO
  if (await sinPermisoEstudiante()) return { ok: false, mensaje: SIN_PERMISO }
  const r = await avanzarIntento(intentoId)
  return r.ok ? { ok: true, vista: r.datos } : falla(r)
}

export async function enviarIntentoAction(intentoId: string): Promise<ResultadoEnvio> {
  if (!idValido(intentoId)) return ID_INVALIDO
  if (await sinPermisoEstudiante()) return { ok: false, mensaje: SIN_PERMISO }
  const r = await enviarIntento(intentoId)
  if (r.ok) {
    revalidatePath("/estudiante/evaluaciones")
    return { ok: true, envio: r.datos }
  }
  return { ...falla(r), faltantes: r.error === "obligatorias-sin-responder" }
}

// ------------------------------------------------------------------ estudiante: respuestas abiertas (D-210, D-217)
export type ResultadoAdjuntos = { ok: true; ahora: string; respondida: boolean; adjuntos: AdjuntoEstudianteApi[] } | { ok: false; mensaje: string; cerrado?: boolean; reintentable?: boolean }

/** Guarda el texto de una pregunta abierta. El tope exacto (500 o 20.000 puntos de código) lo aplica el servidor según el tipo. */
export async function guardarTextoRespuestaAction(intentoId: string, preguntaIntentoId: string, textoRespuesta: string): Promise<ResultadoGuardado> {
  if (!idValido(intentoId) || !idValido(preguntaIntentoId) || typeof textoRespuesta !== "string") return ID_INVALIDO
  // Un punto de código ocupa hasta 2 unidades de `length`: este corte solo frena abusos, no sustituye al del servidor.
  if (textoRespuesta.length > MAX_TEXTO_LARGA * 2) return { ok: false, mensaje: mensajeErrorEvaluacion("texto-demasiado-largo", "La respuesta es demasiado larga.") }
  if (await sinPermisoEstudiante()) return { ok: false, mensaje: SIN_PERMISO }
  const r = await guardarTextoRespuesta(intentoId, preguntaIntentoId, textoRespuesta)
  return r.ok ? { ok: true, ahora: r.datos.ahora, respondida: r.datos.respondida, guardadoEn: r.datos.guardadoEn.iso } : falla(r)
}

/** Quita un adjunto de la respuesta mientras el intento está en curso (D-217); queda marcado como retirado. */
export async function quitarAdjuntoRespuestaAction(intentoId: string, preguntaIntentoId: string, archivoId: string): Promise<ResultadoAdjuntos> {
  if (!idValido(intentoId) || !idValido(preguntaIntentoId) || !idValido(archivoId)) return ID_INVALIDO
  if (await sinPermisoEstudiante()) return { ok: false, mensaje: SIN_PERMISO }
  const r = await quitarAdjuntoDeRespuesta(intentoId, preguntaIntentoId, archivoId)
  return r.ok ? { ok: true, ahora: r.datos.ahora, respondida: r.datos.respondida, adjuntos: r.datos.adjuntos } : falla(r)
}
