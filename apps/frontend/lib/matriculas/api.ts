import { enviarApi, llamarApi } from "@/lib/api/servidor"
import type { CandidatasApi, HistorialMatriculaApi, MatriculaApi, MiMatriculaApi, VerificacionApi } from "@/lib/matriculas/tipos"

export * from "@/lib/matriculas/tipos"

/** Llamadas de matrículas (§8). Solo servidor: llevan la sesión del usuario. */

const id = encodeURIComponent

// ------------------------------------------------------------------ gestión
export const listarCandidatas = (convocatoriaId: string) => llamarApi<CandidatasApi>(`/matriculas/candidatas?convocatoriaId=${id(convocatoriaId)}`)
export const listarMatriculas = (convocatoriaId: string) => llamarApi<{ matriculas: MatriculaApi[] }>(`/matriculas?convocatoriaId=${id(convocatoriaId)}`)
export const verMatricula = (matriculaId: string) =>
  llamarApi<{ matricula: MatriculaApi & { historial: HistorialMatriculaApi[] } }>(`/matriculas/${id(matriculaId)}`)
export const registrarMatricula = (postulacionId: string) => enviarApi<{ matricula: MatriculaApi }>("/matriculas", "POST", { postulacionId })
export const retirarMatricula = (matriculaId: string, motivo: string) =>
  enviarApi<{ matricula: MatriculaApi }>(`/matriculas/${id(matriculaId)}/retirar`, "POST", { motivo })

// ------------------------------------------------------------------ estudiante
export const listarMisMatriculas = () => llamarApi<{ matriculas: MiMatriculaApi[] }>("/mi-matricula")

// ------------------------------------------------------------------ pública (sin sesión)
export const verificarMatricula = (codigo: string) => llamarApi<VerificacionApi>(`/verificacion/matriculas/${id(codigo)}`)
