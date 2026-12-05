"use server"

import { revalidatePath } from "next/cache"
import { leerSesion } from "@/lib/auth/session"
import { idValido } from "@/lib/actividades/tipos"
import type { ResultadoApi } from "@/lib/api/servidor"
import {
  activarPlantilla,
  crearPlantilla,
  cuerpoPlantilla,
  desactivarPlantilla,
  editarPlantilla,
  mensajeErrorPlantilla,
  primerProblema,
  validarPlantilla,
  type FormularioPlantilla,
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
