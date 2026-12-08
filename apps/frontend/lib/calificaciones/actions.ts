"use server"

import { revalidatePath } from "next/cache"
import { leerSesion } from "@/lib/auth/session"
import { idValido } from "@/lib/actividades/tipos"
import type { ResultadoApi } from "@/lib/api/servidor"
import {
  activarPlantilla,
  asignarPlantillaAdmin,
  asignarPlantillaTutor,
  crearPlantilla,
  cerrarAsignatura,
  cerrarCurso,
  cuerpoPlantilla,
  cuerpoReapertura,
  publicarCierre,
  publicarCurso,
  desactivarPlantilla,
  cuerpoEditarPonderacion,
  cuerpoPonderar,
  editarPlantilla,
  editarPonderacion,
  aMotivosCierre,
  mensajeErrorCierre,
  mensajeErrorPlan,
  reabrirCierre,
  validarMotivoReapertura,
  type LoteCierresApi,
  type LotePublicacionesApi,
  type MotivoCierreApi,
  mensajeErrorPlantilla,
  ponderarElemento,
  primerProblema,
  retirarPonderacion,
  validarMotivo,
  validarPlantilla,
  validarPuntos,
  type FormularioPlantilla,
  type TipoElemento,
} from "@/lib/calificaciones/api"

export type ResultadoAccion = { ok: true } | { ok: false; mensaje: string }

const SIN_PERMISO = "Tu sesión no tiene permiso para esta operación."
const ID_INVALIDO: ResultadoAccion = { ok: false, mensaje: "La plantilla no es válida. Actualiza la página." }

/** Solo el administrador gestiona las plantillas (§12.1); el backend vuelve a exigir el rol. */
async function esAdmin(): Promise<boolean> {
  const sesion = await leerSesion()
  return sesion?.rolActivo === "admin"
}

async function ejecutar(operacion: () => Promise<ResultadoApi<unknown>>): Promise<ResultadoAccion> {
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorPlantilla(r.error, r.mensaje) }
  revalidatePath("/calificaciones")
  return { ok: true }
}

/** Normaliza lo que llega del cliente: los argumentos de una acción de servidor no son de fiar. */
function limpiar(d: FormularioPlantilla): FormularioPlantilla | null {
  if (!d || typeof d !== "object" || typeof d.nombre !== "string" || !Array.isArray(d.categorias)) return null
  const categorias = d.categorias.map((c, i) => ({ clave: `c${i}`, nombre: typeof c?.nombre === "string" ? c.nombre : "", puntos: typeof c?.puntos === "string" ? c.puntos : "" }))
  return { nombre: d.nombre, categorias }
}

export async function crearPlantillaAction(datos: FormularioPlantilla): Promise<ResultadoAccion> {
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const f = limpiar(datos)
  const v = f && validarPlantilla(f)
  if (!f || !v || !v.ok) return { ok: false, mensaje: v ? primerProblema(v) : "Los datos no son válidos." }
  return ejecutar(() => crearPlantilla(cuerpoPlantilla(f)))
}

export async function editarPlantillaAction(plantillaId: string, datos: FormularioPlantilla): Promise<ResultadoAccion> {
  if (!idValido(plantillaId)) return ID_INVALIDO
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const f = limpiar(datos)
  const v = f && validarPlantilla(f)
  if (!f || !v || !v.ok) return { ok: false, mensaje: v ? primerProblema(v) : "Los datos no son válidos." }
  return ejecutar(() => editarPlantilla(plantillaId, cuerpoPlantilla(f)))
}

export async function activarPlantillaAction(plantillaId: string): Promise<ResultadoAccion> {
  if (!idValido(plantillaId)) return ID_INVALIDO
  return ejecutar(() => activarPlantilla(plantillaId))
}

export async function desactivarPlantillaAction(plantillaId: string): Promise<ResultadoAccion> {
  if (!idValido(plantillaId)) return ID_INVALIDO
  return ejecutar(() => desactivarPlantilla(plantillaId))
}

// ------------------------------------------------------------------ plan de calificación (§12.2)
async function ejecutarPlan(rol: "tutor" | "admin", operacion: () => Promise<ResultadoApi<unknown>>, rutas: string[]): Promise<ResultadoAccion> {
  if ((await leerSesion())?.rolActivo !== rol) return { ok: false, mensaje: SIN_PERMISO }
  const r = await operacion()
  if (!r.ok) return { ok: false, mensaje: mensajeErrorPlan(r.error, r.mensaje) }
  for (const ruta of rutas) revalidatePath(ruta)
  return { ok: true }
}
const rutasTutor = (asignaturaId: string) => [`/tutor/calificaciones/${asignaturaId}`, "/tutor/calificaciones"]
const ASIGNATURA_INVALIDA: ResultadoAccion = { ok: false, mensaje: "La asignatura no es válida. Actualiza la página." }
const PONDERACION_INVALIDA: ResultadoAccion = { ok: false, mensaje: "La ponderación no es válida. Actualiza la página." }

export async function asignarPlantillaTutorAction(asignaturaId: string, plantillaId: string): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId) || !idValido(plantillaId)) return ASIGNATURA_INVALIDA
  return ejecutarPlan("tutor", () => asignarPlantillaTutor(asignaturaId, plantillaId), rutasTutor(asignaturaId))
}

export async function asignarPlantillaAdminAction(asignaturaId: string, plantillaId: string): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId) || !idValido(plantillaId)) return ASIGNATURA_INVALIDA
  return ejecutarPlan("admin", () => asignarPlantillaAdmin(asignaturaId, plantillaId), [`/calificaciones/asignaturas/${asignaturaId}`])
}

export async function ponderarElementoAction(asignaturaId: string, elemento: { tipo: TipoElemento; id: string }, categoriaPlanId: string, puntos: string): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId) || !idValido(categoriaPlanId) || !elemento || !idValido(elemento.id) || (elemento.tipo !== "actividad" && elemento.tipo !== "evaluacion")) return ASIGNATURA_INVALIDA
  const v = validarPuntos(String(puntos))
  if (!v.ok) return { ok: false, mensaje: v.error ?? "Revisa los puntos." }
  return ejecutarPlan("tutor", () => ponderarElemento(asignaturaId, cuerpoPonderar(elemento, categoriaPlanId, puntos)), rutasTutor(asignaturaId))
}

/** `exigeMotivo` lo calcula la interfaz (calificaciones publicadas, D-272); el backend vuelve a comprobarlo. */
export async function editarPonderacionAction(
  asignaturaId: string,
  ponderacionId: string,
  datos: { puntos: string; categoriaPlanId?: string; motivo?: string },
  exigeMotivo = false,
): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId) || !idValido(ponderacionId) || (datos.categoriaPlanId && !idValido(datos.categoriaPlanId))) return PONDERACION_INVALIDA
  const v = validarPuntos(String(datos.puntos))
  if (!v.ok) return { ok: false, mensaje: v.error ?? "Revisa los puntos." }
  const m = validarMotivo(datos.motivo ?? "", exigeMotivo)
  if (m) return { ok: false, mensaje: m }
  return ejecutarPlan("tutor", () => editarPonderacion(ponderacionId, cuerpoEditarPonderacion(datos)), rutasTutor(asignaturaId))
}

export async function retirarPonderacionAction(asignaturaId: string, ponderacionId: string, motivo: string, exigeMotivo = false): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId) || !idValido(ponderacionId)) return PONDERACION_INVALIDA
  const m = validarMotivo(motivo ?? "", exigeMotivo)
  if (m) return { ok: false, mensaje: m }
  return ejecutarPlan("tutor", () => retirarPonderacion(ponderacionId, motivo?.trim() || undefined), rutasTutor(asignaturaId))
}

// ------------------------------------------------------------------ cierres (§12.5, §12.7): solo el administrador; el backend vuelve a exigir el rol
export type ResultadoCierre = { ok: true } | { ok: false; mensaje: string; motivos?: MotivoCierreApi[] }
export type ResultadoLote = { ok: true; lote: LoteCierresApi } | { ok: false; mensaje: string }

export async function cerrarAsignaturaAction(asignaturaId: string): Promise<ResultadoCierre> {
  if (!idValido(asignaturaId)) return ASIGNATURA_INVALIDA
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const r = await cerrarAsignatura(asignaturaId)
  if (!r.ok) {
    const motivos = r.error === "no-se-puede-cerrar" ? aMotivosCierre(r.motivos) : []
    return { ok: false, mensaje: mensajeErrorCierre(r.error, r.mensaje), ...(motivos.length > 0 ? { motivos } : {}) }
  }
  revalidatePath(`/calificaciones/asignaturas/${asignaturaId}`)
  return { ok: true }
}

export async function cerrarCursoAction(cursoId: string): Promise<ResultadoLote> {
  if (!idValido(cursoId)) return { ok: false, mensaje: "El curso no es válido. Actualiza la página." }
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const r = await cerrarCurso(cursoId)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorCierre(r.error, r.mensaje) }
  revalidatePath("/calificaciones")
  revalidatePath(`/cursos/${cursoId}`)
  return { ok: true, lote: r.datos }
}

export async function reabrirCierreAction(asignaturaId: string, cierreId: string, motivo: string): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId) || !idValido(cierreId)) return { ok: false, mensaje: "El cierre no es válido. Actualiza la página." }
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const problema = validarMotivoReapertura(motivo)
  if (problema) return { ok: false, mensaje: problema }
  const r = await reabrirCierre(cierreId, cuerpoReapertura(motivo))
  if (!r.ok) return { ok: false, mensaje: mensajeErrorCierre(r.error, r.mensaje) }
  revalidatePath(`/calificaciones/asignaturas/${asignaturaId}`)
  return { ok: true }
}

// ------------------------------------------------------------------ publicación (§12.6): solo el administrador; irreversible
export type ResultadoLotePublicacion = { ok: true; lote: LotePublicacionesApi } | { ok: false; mensaje: string }

export async function publicarCierreAction(asignaturaId: string, cierreId: string): Promise<ResultadoAccion> {
  if (!idValido(asignaturaId) || !idValido(cierreId)) return { ok: false, mensaje: "El cierre no es válido. Actualiza la página." }
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const r = await publicarCierre(cierreId)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorCierre(r.error, r.mensaje) }
  revalidatePath(`/calificaciones/asignaturas/${asignaturaId}`)
  revalidatePath("/estudiante/calificaciones")
  return { ok: true }
}

export async function publicarCursoAction(cursoId: string): Promise<ResultadoLotePublicacion> {
  if (!idValido(cursoId)) return { ok: false, mensaje: "El curso no es válido. Actualiza la página." }
  if (!(await esAdmin())) return { ok: false, mensaje: SIN_PERMISO }
  const r = await publicarCurso(cursoId)
  if (!r.ok) return { ok: false, mensaje: mensajeErrorCierre(r.error, r.mensaje) }
  revalidatePath("/calificaciones")
  revalidatePath(`/cursos/${cursoId}`)
  revalidatePath("/estudiante/calificaciones")
  return { ok: true, lote: r.datos }
}
