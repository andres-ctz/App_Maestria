"use server"

import { revalidatePath } from "next/cache"
import type { ResultadoApi } from "@/lib/api/servidor"
import {
  agregarGrupo,
  archivarConjunto,
  archivarGrupo,
  asignarIntegrante,
  borrarConjunto,
  borrarGrupo,
  cambiarInscripcion,
  crearConjunto,
  editarConjunto,
  editarGrupo,
  mensajeErrorGrupo,
  mensajeErrorUnirse,
  motivoValido,
  moverIntegrante,
  quitarIntegrante,
  repartirFaltantes,
  unirseAGrupo,
  MAX_CAPACIDAD,
  MAX_GRUPOS,
  type AccionArchivo,
  type AccionInscripcion,
  type DatosCrearConjunto,
  type DatosEditarConjunto,
  type DatosEditarGrupo,
  type DatosGrupo,
  type RepartoApi,
} from "@/lib/grupos/api"
import { leerSesion } from "@/lib/auth/session"
import type { Role } from "@/lib/types"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }
export type ResultadoReparto = { ok: true; reparto: Pick<RepartoApi, "asignados" | "noUbicados"> } | { ok: false; mensaje: string }

/** Gestionan los grupos solo los tutores (D-103); el estudiante solo se une (D-104). El backend vuelve a validar. */
const TUTOR: Role[] = ["tutor"]
const ESTUDIANTE: Role[] = ["postulante"]
const SIN_PERMISO = "Tu sesión no tiene permiso para esta operación."

async function permitido(roles: Role[]): Promise<boolean> {
  const sesion = await leerSesion()
  return Boolean(sesion && roles.includes(sesion.rolActivo))
}

function refrescar() {
  revalidatePath("/tutor/grupos")
  revalidatePath("/tutor/grupos/[asignaturaId]", "page")
  revalidatePath("/estudiante")
  revalidatePath("/cursos/[id]", "page")
}

async function ejecutar(operacion: () => Promise<ResultadoApi<unknown>>, roles: Role[], traducir = mensajeErrorGrupo): Promise<ResultadoAccion> {
  if (!(await permitido(roles))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: traducir(r.error, r.mensaje) }
  refrescar()
  return { ok: true }
}

/** Un id válido tiene el mismo formato que las rutas (`lib/modules.ts`); el resto ni se envía al backend. */
const ID = /^[A-Za-z0-9_-]{1,40}$/
const idValido = (x: unknown): x is string => typeof x === "string" && ID.test(x)
const ID_INVALIDO: { ok: false; mensaje: string } = { ok: false, mensaje: "El elemento no es válido. Actualiza la página." }

/** Sin nombre = vacío o que no sea texto (los argumentos de una acción de servidor llegan del cliente). */
const sinNombre = (nombre: unknown) => nombre !== undefined && (typeof nombre !== "string" || nombre.trim().length === 0)
const SIN_NOMBRE: ResultadoAccion = { ok: false, mensaje: "Escribe el nombre." }
const SIN_MOTIVO: ResultadoAccion = { ok: false, mensaje: "Escribe el motivo (de 3 a 500 caracteres)." }
const CAPACIDAD: ResultadoAccion = { ok: false, mensaje: "La capacidad no es válida: la máxima es de 1 a 1000 y la mínima va de 1 a la máxima." }

const entero = (n: unknown, max: number): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= max
function capacidadValida(maxima: unknown, minima: unknown): boolean {
  return entero(maxima, MAX_CAPACIDAD) && (minima === null || minima === undefined || (entero(minima, MAX_CAPACIDAD) && minima <= maxima))
}

const textoOpcional = (t: unknown) => (typeof t === "string" ? t.trim() : "") || null

// ------------------------------------------------------------------ conjuntos
export async function crearConjuntoAction(asignaturaId: string, datos: DatosCrearConjunto): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId)) return ID_INVALIDO
  if (sinNombre(datos.nombre) || !datos.nombre) return SIN_NOMBRE
  if (datos.modo !== "manual" && datos.modo !== "inscripcion") return { ok: false, mensaje: "Elige cómo se forman los grupos." }
  const grupos = datos.grupos
  if (grupos) {
    if (grupos.length === 0 || grupos.length > MAX_GRUPOS || grupos.some((g) => sinNombre(g.nombre) || !capacidadValida(g.capacidadMaxima, g.capacidadMinima))) return CAPACIDAD
  } else if (!entero(datos.cantidadGrupos, MAX_GRUPOS)) {
    return { ok: false, mensaje: `La cantidad de grupos va de 1 a ${MAX_GRUPOS}.` }
  } else if (!capacidadValida(datos.capacidadMaxima, datos.capacidadMinima)) return CAPACIDAD
  const cuerpo: DatosCrearConjunto = {
    nombre: datos.nombre.trim(),
    descripcion: textoOpcional(datos.descripcion),
    modo: datos.modo,
    ...(grupos ? { grupos: grupos.map((g) => ({ ...g, nombre: typeof g.nombre === "string" ? g.nombre.trim() : undefined })) } : { cantidadGrupos: datos.cantidadGrupos, capacidadMaxima: datos.capacidadMaxima, ...(datos.capacidadMinima ? { capacidadMinima: datos.capacidadMinima } : {}) }),
    ...(datos.modo === "inscripcion" && datos.fechaLimiteInscripcion ? { fechaLimiteInscripcion: datos.fechaLimiteInscripcion } : {}),
  }
  return ejecutar(() => crearConjunto(asignaturaId, cuerpo), TUTOR)
}

/** Reemplaza (D-125): siempre se envían nombre, descripción y fecha límite. */
export async function editarConjuntoAction(conjuntoId: string, datos: DatosEditarConjunto): Promise<ResultadoAccion> {
  if (!idValido(conjuntoId)) return ID_INVALIDO
  if (sinNombre(datos.nombre) || !datos.nombre) return SIN_NOMBRE
  return ejecutar(
    () => editarConjunto(conjuntoId, { nombre: datos.nombre.trim(), descripcion: textoOpcional(datos.descripcion), fechaLimiteInscripcion: typeof datos.fechaLimiteInscripcion === "string" ? datos.fechaLimiteInscripcion || null : null }),
    TUTOR,
  )
}

export async function cambiarInscripcionAction(conjuntoId: string, accion: AccionInscripcion, fechaLimiteInscripcion?: string | null): Promise<ResultadoAccion> {
  if (!idValido(conjuntoId)) return ID_INVALIDO
  if (accion !== "abrir" && accion !== "cerrar") return { ok: false, mensaje: SIN_PERMISO }
  return ejecutar(() => cambiarInscripcion(conjuntoId, accion, fechaLimiteInscripcion === undefined ? undefined : fechaLimiteInscripcion || null), TUTOR)
}

export async function repartirAction(conjuntoId: string): Promise<ResultadoReparto> {
  if (!idValido(conjuntoId)) return ID_INVALIDO
  if (!(await permitido(TUTOR))) return { ok: false, mensaje: SIN_PERMISO }
  const r = await repartirFaltantes(conjuntoId)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorGrupo(r.error, r.mensaje) }
  refrescar()
  return { ok: true, reparto: { asignados: r.datos.asignados, noUbicados: r.datos.noUbicados } }
}

export async function borrarConjuntoAction(conjuntoId: string): Promise<ResultadoAccion> {
  if (!idValido(conjuntoId)) return ID_INVALIDO
  return ejecutar(() => borrarConjunto(conjuntoId), TUTOR)
}

/** D-127: archivar o restaurar un conjunto o un grupo. El backend valida alcance, estado del curso e integrantes. */
const accionArchivoValida = (a: unknown): a is AccionArchivo => a === "archivar" || a === "restaurar"

export async function archivarConjuntoAction(conjuntoId: string, accion: AccionArchivo): Promise<ResultadoAccion> {
  if (!idValido(conjuntoId) || !accionArchivoValida(accion)) return ID_INVALIDO
  return ejecutar(() => archivarConjunto(conjuntoId, accion), TUTOR)
}

export async function archivarGrupoAction(grupoId: string, accion: AccionArchivo): Promise<ResultadoAccion> {
  if (!idValido(grupoId) || !accionArchivoValida(accion)) return ID_INVALIDO
  return ejecutar(() => archivarGrupo(grupoId, accion), TUTOR)
}

// ------------------------------------------------------------------ grupos
export async function agregarGrupoAction(conjuntoId: string, datos: DatosGrupo): Promise<ResultadoAccion> {
  if (!idValido(conjuntoId)) return ID_INVALIDO
  if (sinNombre(datos.nombre)) return SIN_NOMBRE
  if (!capacidadValida(datos.capacidadMaxima, datos.capacidadMinima)) return CAPACIDAD
  const nombre = typeof datos.nombre === "string" ? datos.nombre.trim() : undefined
  return ejecutar(() => agregarGrupo(conjuntoId, { ...(nombre ? { nombre } : {}), capacidadMaxima: datos.capacidadMaxima, ...(datos.capacidadMinima ? { capacidadMinima: datos.capacidadMinima } : {}) }), TUTOR)
}

/** Reemplaza (D-125): siempre se envían nombre y las dos capacidades (`null` quita la mínima). */
export async function editarGrupoAction(grupoId: string, datos: DatosEditarGrupo): Promise<ResultadoAccion> {
  if (!idValido(grupoId)) return ID_INVALIDO
  if (!datos.nombre || sinNombre(datos.nombre)) return SIN_NOMBRE
  if (!capacidadValida(datos.capacidadMaxima, datos.capacidadMinima)) return CAPACIDAD
  return ejecutar(() => editarGrupo(grupoId, { nombre: datos.nombre.trim(), capacidadMaxima: datos.capacidadMaxima, capacidadMinima: datos.capacidadMinima ?? null }), TUTOR)
}

export async function borrarGrupoAction(grupoId: string): Promise<ResultadoAccion> {
  if (!idValido(grupoId)) return ID_INVALIDO
  return ejecutar(() => borrarGrupo(grupoId), TUTOR)
}

// ------------------------------------------------------------------ integrantes
export async function asignarIntegranteAction(grupoId: string, matriculaId: string, motivo?: string): Promise<ResultadoAccion> {
  if (!idValido(grupoId) || !idValido(matriculaId)) return ID_INVALIDO
  const limpio = typeof motivo === "string" ? motivo.trim() : undefined
  if (limpio && !motivoValido(limpio)) return SIN_MOTIVO
  return ejecutar(() => asignarIntegrante(grupoId, matriculaId, limpio || undefined), TUTOR)
}

export async function moverIntegranteAction(pertenenciaId: string, grupoDestinoId: string, motivo: string): Promise<ResultadoAccion> {
  if (!idValido(pertenenciaId) || !idValido(grupoDestinoId)) return ID_INVALIDO
  if (!motivoValido(motivo)) return SIN_MOTIVO
  return ejecutar(() => moverIntegrante(pertenenciaId, grupoDestinoId, motivo.trim()), TUTOR)
}

export async function quitarIntegranteAction(pertenenciaId: string, motivo: string): Promise<ResultadoAccion> {
  if (!idValido(pertenenciaId)) return ID_INVALIDO
  if (!motivoValido(motivo)) return SIN_MOTIVO
  return ejecutar(() => quitarIntegrante(pertenenciaId, motivo.trim()), TUTOR)
}

// ------------------------------------------------------------------ estudiante
/** El backend toma a la persona y su matrícula de la sesión; aquí solo viaja el grupo. */
export async function unirseAction(grupoId: string): Promise<ResultadoAccion> {
  if (!idValido(grupoId)) return ID_INVALIDO
  return ejecutar(() => unirseAGrupo(grupoId), ESTUDIANTE, mensajeErrorUnirse)
}
