import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import {
  aGruposDeAsignatura,
  aGruposDeCurso,
  aMisGrupos,
  aReparto,
  type ConjuntoApi,
  type GruposDeAsignaturaApi,
  type GruposDeCursoApi,
  type IndiceTutorApi,
  type MisGruposApi,
  type RepartoApi,
} from "@/lib/grupos/tipos"

export * from "@/lib/grupos/tipos"

/** Llamadas de grupos de estudiantes (§9.4). Solo servidor: llevan la sesión del usuario. */

const id = encodeURIComponent
type Conjunto = { conjunto: ConjuntoApi }

export interface DatosGrupo {
  nombre?: string
  capacidadMaxima: number
  capacidadMinima?: number | null
}
export interface DatosCrearConjunto {
  nombre: string
  descripcion?: string | null
  modo: "manual" | "inscripcion"
  cantidadGrupos?: number
  capacidadMaxima?: number
  capacidadMinima?: number
  grupos?: DatosGrupo[]
  fechaLimiteInscripcion?: string | null
}
/** Edita REEMPLAZANDO (D-125): se envían siempre todos los campos. */
export interface DatosEditarConjunto {
  nombre: string
  descripcion: string | null
  fechaLimiteInscripcion: string | null
}
export interface DatosEditarGrupo {
  nombre: string
  capacidadMaxima: number
  capacidadMinima: number | null
}

async function conLista<T, U>(r: Promise<ResultadoApi<T>>, adaptar: (d: T) => U): Promise<ResultadoApi<U>> {
  const x = await r
  return x.ok ? { ok: true, datos: adaptar(x.datos) } : x
}

// ------------------------------------------------------------------ tutor
export const indiceGruposDeTutor = () => llamarApi<IndiceTutorApi>("/tutor/grupos")
export const gruposDeAsignatura = (asignaturaId: string) =>
  conLista(llamarApi<GruposDeAsignaturaApi>(`/tutor/asignaturas/${id(asignaturaId)}/conjuntos-grupos`), aGruposDeAsignatura)
export const crearConjunto = (asignaturaId: string, datos: DatosCrearConjunto) =>
  enviarApi<{ conjuntoId: string } & Conjunto>(`/tutor/asignaturas/${id(asignaturaId)}/conjuntos-grupos`, "POST", datos)
export const editarConjunto = (conjuntoId: string, datos: DatosEditarConjunto) => enviarApi<Conjunto>(`/tutor/conjuntos-grupos/${id(conjuntoId)}`, "PUT", datos)

/** Rutas cerradas de los cambios de inscripción: ninguna parte de la URL viene del usuario. */
const RUTA_INSCRIPCION = { abrir: "abrir-inscripcion", cerrar: "cerrar-inscripcion" } as const
export type AccionInscripcion = keyof typeof RUTA_INSCRIPCION
export const cambiarInscripcion = (conjuntoId: string, accion: AccionInscripcion, fechaLimiteInscripcion?: string | null) =>
  enviarApi<Conjunto>(`/tutor/conjuntos-grupos/${id(conjuntoId)}/${RUTA_INSCRIPCION[accion]}`, "POST", accion === "abrir" && fechaLimiteInscripcion !== undefined ? { fechaLimiteInscripcion } : {})

export const repartirFaltantes = (conjuntoId: string) => conLista(enviarApi<RepartoApi>(`/tutor/conjuntos-grupos/${id(conjuntoId)}/repartir`, "POST"), aReparto)
export const agregarGrupo = (conjuntoId: string, datos: DatosGrupo) => enviarApi<Conjunto>(`/tutor/conjuntos-grupos/${id(conjuntoId)}/grupos`, "POST", datos)
export const borrarConjunto = (conjuntoId: string) => enviarApi<GruposDeAsignaturaApi>(`/tutor/conjuntos-grupos/${id(conjuntoId)}/borrar`, "POST")
export const editarGrupo = (grupoId: string, datos: DatosEditarGrupo) => enviarApi<Conjunto>(`/tutor/grupos/${id(grupoId)}`, "PUT", datos)
/** Rutas cerradas de archivar y restaurar (D-127): ninguna parte de la URL viene del usuario. */
export type AccionArchivo = "archivar" | "restaurar"
export const archivarConjunto = (conjuntoId: string, accion: AccionArchivo) => enviarApi<Conjunto>(`/tutor/conjuntos-grupos/${id(conjuntoId)}/${accion === "archivar" ? "archivar" : "restaurar"}`, "POST")
export const archivarGrupo = (grupoId: string, accion: AccionArchivo) => enviarApi<Conjunto>(`/tutor/grupos/${id(grupoId)}/${accion === "archivar" ? "archivar" : "restaurar"}`, "POST")
export const borrarGrupo = (grupoId: string) => enviarApi<Conjunto>(`/tutor/grupos/${id(grupoId)}/borrar`, "POST")
export const asignarIntegrante = (grupoId: string, matriculaId: string, motivo?: string) =>
  enviarApi<Conjunto>(`/tutor/grupos/${id(grupoId)}/integrantes`, "POST", { matriculaId, ...(motivo ? { motivo } : {}) })
export const moverIntegrante = (pertenenciaId: string, grupoDestinoId: string, motivo: string) =>
  enviarApi<Conjunto>(`/tutor/pertenencias-grupo/${id(pertenenciaId)}/mover`, "POST", { grupoDestinoId, motivo })
export const quitarIntegrante = (pertenenciaId: string, motivo: string) =>
  enviarApi<Conjunto>(`/tutor/pertenencias-grupo/${id(pertenenciaId)}/quitar`, "POST", { motivo })

// ------------------------------------------------------------------ estudiante
export const listarMisGrupos = () => conLista(llamarApi<MisGruposApi>("/mi-curso/grupos"), aMisGrupos)
export const unirseAGrupo = (grupoId: string) => enviarApi<MisGruposApi>(`/mi-curso/grupos/${id(grupoId)}/unirse`, "POST")

// ------------------------------------------------------------------ administrador y coordinador (solo consulta)
export const gruposDeCurso = (cursoId: string) => conLista(llamarApi<GruposDeCursoApi>(`/cursos/${id(cursoId)}/grupos`), aGruposDeCurso)
