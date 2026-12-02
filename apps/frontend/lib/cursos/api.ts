import { enviarApi, llamarApi } from "@/lib/api/servidor"
import type { CursoResumenApi, CursoVistaApi, DatosAsignatura, DatosEstructura, MiCursoApi } from "@/lib/cursos/tipos"

export * from "@/lib/cursos/tipos"

/** Llamadas de cursos, módulos y asignaturas (§9). Solo servidor: llevan la sesión del usuario. */

const id = encodeURIComponent
type Escritura = { curso: CursoVistaApi }

// ------------------------------------------------------------------ gestión (administrador y coordinador)
export const listarCursos = () => llamarApi<{ cursos: CursoResumenApi[] }>("/cursos")
export const verCurso = (cursoId: string) => llamarApi<{ curso: CursoVistaApi }>(`/cursos/${id(cursoId)}`)
export const editarCurso = (cursoId: string, datos: { nombre: string; descripcion?: string | null }) =>
  enviarApi<Escritura>(`/cursos/${id(cursoId)}`, "PUT", datos)

export const crearModulo = (cursoId: string, datos: DatosEstructura) => enviarApi<Escritura>(`/cursos/${id(cursoId)}/modulos`, "POST", datos)
export const editarModulo = (moduloId: string, datos: DatosEstructura) => enviarApi<Escritura>(`/modulos/${id(moduloId)}`, "PUT", datos)
export const quitarModulo = (moduloId: string) => enviarApi<Escritura>(`/modulos/${id(moduloId)}/quitar`, "POST")

export const crearAsignatura = (cursoId: string, datos: DatosAsignatura) =>
  enviarApi<Escritura>(`/cursos/${id(cursoId)}/asignaturas`, "POST", datos)
export const editarAsignatura = (asignaturaId: string, datos: DatosAsignatura) =>
  enviarApi<Escritura>(`/asignaturas/${id(asignaturaId)}`, "PUT", datos)
export const quitarAsignatura = (asignaturaId: string) => enviarApi<Escritura>(`/asignaturas/${id(asignaturaId)}/quitar`, "POST")

// ------------------------------------------------------------------ estudiante
export const listarMisCursos = () => llamarApi<{ cursos: MiCursoApi[] }>("/mi-curso")
