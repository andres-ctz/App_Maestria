import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import { aDetalleTutor } from "@/lib/cursos/tipos"
import type {
  AsignacionTutorApi,
  CursoResumenApi,
  CursoTutorDetalleApi,
  CursoTutorResumenApi,
  CursoVistaApi,
  DatosAsignatura,
  DatosEstructura,
  DatosAsignarTutor,
  MiCursoApi,
  RespuestaCursoTutorApi,
} from "@/lib/cursos/tipos"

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

// ------------------------------------------------------------------ asignaciones de tutores (§9, fase B)
type Tutores = { tutores: AsignacionTutorApi[] }
export const listarTutoresDeCurso = (cursoId: string) => llamarApi<Tutores>(`/cursos/${id(cursoId)}/tutores`)
export const asignarTutor = (cursoId: string, datos: DatosAsignarTutor) =>
  enviarApi<Tutores & { asignacionId: string }>(`/cursos/${id(cursoId)}/tutores`, "POST", datos)
const RUTA_ACCION_TUTOR = { suspender: "suspender", reactivar: "reactivar", finalizar: "finalizar" } as const
export const cambiarAsignacionTutor = (asignacionId: string, accion: keyof typeof RUTA_ACCION_TUTOR, motivo: string) =>
  enviarApi<Tutores>(`/asignaciones-tutor/${id(asignacionId)}/${RUTA_ACCION_TUTOR[accion]}`, "POST", { motivo })
export const reasignarTutor = (asignacionId: string, nuevoTutorId: string, motivo: string) =>
  enviarApi<Tutores & { asignacionId: string }>(`/asignaciones-tutor/${id(asignacionId)}/reasignar`, "POST", { nuevoTutorId, motivo })

// ------------------------------------------------------------------ tutor
export const listarCursosDeTutor = () => llamarApi<{ cursos: CursoTutorResumenApi[] }>("/tutor/cursos")
export async function verCursoDeTutor(cursoId: string): Promise<ResultadoApi<CursoTutorDetalleApi>> {
  const r = await llamarApi<RespuestaCursoTutorApi>(`/tutor/cursos/${id(cursoId)}`)
  return r.ok ? { ok: true, datos: aDetalleTutor(r.datos) } : r
}
