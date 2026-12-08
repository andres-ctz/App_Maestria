/**
 * Rutas del backend para las descargas de archivos de las evaluaciones (§11, fase B). Funciones puras (sin Next): cada ruta se arma
 * desde ids ya validados y una lista cerrada de roles. Las subidas están en `SUBIDAS` (`lib/actividades/rutas-api.ts`).
 */
import { idValido } from "@/lib/actividades/tipos"
import type { Role } from "@/lib/types"

const id = encodeURIComponent

/** Archivo adjunto a la respuesta de una pregunta abierta. El estudiante, solo el suyo (D-218); el backend decide el resto. */
export function rutaBackendArchivoRespuesta(rol: Role, intentoId: unknown, archivoId: unknown): string | null {
  if (!idValido(intentoId) || !idValido(archivoId)) return null
  switch (rol) {
    case "tutor":
      return `/tutor/intentos-evaluacion/${id(intentoId)}/archivos/${id(archivoId)}`
    case "postulante":
      return `/mi-curso/evaluaciones/intentos/${id(intentoId)}/archivos/${id(archivoId)}`
    case "admin":
    case "coordinador":
      return `/intentos-evaluacion/${id(intentoId)}/archivos/${id(archivoId)}`
    default:
      return null
  }
}

/** Archivo de la retroalimentación de la calificación de una evaluación (D-215). */
export function rutaBackendArchivoRetroalimentacionEvaluacion(rol: Role, calificacionId: unknown, archivoId: unknown): string | null {
  if (!idValido(calificacionId) || !idValido(archivoId)) return null
  switch (rol) {
    case "tutor":
      return `/tutor/calificaciones-evaluacion/${id(calificacionId)}/archivos/${id(archivoId)}`
    case "postulante":
      return `/mi-curso/evaluaciones/calificaciones/${id(calificacionId)}/archivos/${id(archivoId)}`
    case "admin":
    case "coordinador":
      return `/calificaciones-evaluacion/${id(calificacionId)}/archivos/${id(archivoId)}`
    default:
      return null
  }
}
