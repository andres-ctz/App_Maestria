/**
 * Rutas del backend para descargas y subidas de actividades, y comprobaciones de las subidas.
 * Funciones puras (sin Next): cada ruta se arma desde ids ya validados y una lista cerrada de roles.
 */
import { idValido, MAX_ARCHIVOS_INTENTO } from "@/lib/actividades/tipos"
import { TAMANO_MAXIMO_MB } from "@/lib/postulaciones/tipos"
import type { Role } from "@/lib/types"

const id = encodeURIComponent

/** Adjunto de una actividad: el prefijo depende del rol activo. */
export function rutaBackendAdjunto(rol: Role, actividadId: unknown, archivoId: unknown): string | null {
  if (!idValido(actividadId) || !idValido(archivoId)) return null
  switch (rol) {
    case "tutor":
      return `/tutor/actividades/${id(actividadId)}/adjuntos/${id(archivoId)}`
    case "postulante":
      return `/mi-curso/actividades/${id(actividadId)}/adjuntos/${id(archivoId)}`
    case "admin":
    case "coordinador":
      return `/actividades/${id(actividadId)}/adjuntos/${id(archivoId)}`
    default:
      return null
  }
}

/** Archivo de un intento de entrega. */
export function rutaBackendArchivoIntento(rol: Role, intentoId: unknown, archivoId: unknown): string | null {
  if (!idValido(intentoId) || !idValido(archivoId)) return null
  switch (rol) {
    case "tutor":
      return `/tutor/intentos/${id(intentoId)}/archivos/${id(archivoId)}`
    case "postulante":
      return `/mi-curso/actividades/intentos/${id(intentoId)}/archivos/${id(archivoId)}`
    case "admin":
    case "coordinador":
      return `/intentos/${id(intentoId)}/archivos/${id(archivoId)}`
    default:
      return null
  }
}

/** Archivo de la retroalimentación de una calificación (D-165). */
export function rutaBackendArchivoRetroalimentacion(rol: Role, calificacionId: unknown, archivoId: unknown): string | null {
  if (!idValido(calificacionId) || !idValido(archivoId)) return null
  switch (rol) {
    case "tutor":
      return `/tutor/calificaciones/${id(calificacionId)}/archivos/${id(archivoId)}`
    case "postulante":
      return `/mi-curso/actividades/calificaciones/${id(calificacionId)}/archivos/${id(archivoId)}`
    case "admin":
    case "coordinador":
      return `/calificaciones/${id(calificacionId)}/archivos/${id(archivoId)}`
    default:
      return null
  }
}

/** Archivo de una versión de un documento de la convocatoria (§5.3): solo gestión; el coordinador, únicamente de sus programas (lo decide el backend). */
export function rutaBackendDocumentoConvocatoria(rol: Role, convocatoriaId: unknown, documentoId: unknown, versionId: unknown): string | null {
  if (!idValido(convocatoriaId) || !idValido(documentoId) || !idValido(versionId)) return null
  if (rol !== "admin" && rol !== "coordinador") return null
  return `/convocatorias/${id(convocatoriaId)}/documentos/${id(documentoId)}/versiones/${id(versionId)}/archivo`
}

/** Subidas permitidas: quién puede y adónde van. Lista cerrada: ninguna parte de la URL del backend viene del navegador. */
export type TipoSubida =
  | "intento"
  | "adjunto"
  | "retroalimentacion"
  | "postulacion"
  | "respuesta-evaluacion"
  | "retro-evaluacion"
  | "documento-convocatoria"
  | "version-documento-convocatoria"
  | "logotipo-institucional"
const MB = 1024 * 1024
export const SUBIDAS: Record<TipoSubida, { roles: Role[]; /** Cantidad de ids de la ruta. */ ids: number; ruta: (ids: string[]) => string; maxBytes: number }> = {
  // Hasta cinco archivos del tamaño máximo más el margen del multipart (D-137, D-150).
  intento: { roles: ["postulante"], ids: 1, ruta: ([a]) => `/mi-curso/actividades/${id(a)}/intentos`, maxBytes: MAX_ARCHIVOS_INTENTO * TAMANO_MAXIMO_MB * MB + MB },
  // Un archivo por petición.
  adjunto: { roles: ["tutor"], ids: 1, ruta: ([a]) => `/tutor/actividades/${id(a)}/adjuntos`, maxBytes: TAMANO_MAXIMO_MB * MB + MB },
  // Archivo de la retroalimentación de una entrega (D-165): un archivo por petición.
  retroalimentacion: { roles: ["tutor"], ids: 1, ruta: ([e]) => `/tutor/entregas/${id(e)}/retroalimentacion/archivos`, maxBytes: TAMANO_MAXIMO_MB * MB + MB },
  // Documento de una postulación (§6.4): un archivo por petición.
  postulacion: { roles: ["postulante"], ids: 2, ruta: ([p, r]) => `/mis-postulaciones/${id(p)}/documentos/${id(r)}/archivos`, maxBytes: TAMANO_MAXIMO_MB * MB + MB },
  // Archivo de la respuesta a una pregunta abierta (§11, D-200): intento y pregunta del intento; un archivo por petición.
  "respuesta-evaluacion": { roles: ["postulante"], ids: 2, ruta: ([i, p]) => `/mi-curso/evaluaciones/intentos/${id(i)}/respuestas/${id(p)}/archivos`, maxBytes: TAMANO_MAXIMO_MB * MB + MB },
  // Archivo de la retroalimentación de la calificación de una evaluación (D-215): un archivo por petición.
  "retro-evaluacion": { roles: ["tutor"], ids: 1, ruta: ([c]) => `/tutor/calificaciones-evaluacion/${id(c)}/retroalimentacion/archivos`, maxBytes: TAMANO_MAXIMO_MB * MB + MB },
  // Documentos de la convocatoria (§5.3, D-309…D-316): un archivo por petición; solo gestión.
  "documento-convocatoria": { roles: ["admin", "coordinador"], ids: 1, ruta: ([c]) => `/convocatorias/${id(c)}/documentos`, maxBytes: TAMANO_MAXIMO_MB * MB + MB },
  "version-documento-convocatoria": { roles: ["admin", "coordinador"], ids: 2, ruta: ([c, d]) => `/convocatorias/${id(c)}/documentos/${id(d)}/versiones`, maxBytes: TAMANO_MAXIMO_MB * MB + MB },
  // Logotipo institucional (§3.2, D-364): sin ids en la ruta; tope propio de 2 MB más el margen del multipart. Solo administración.
  "logotipo-institucional": { roles: ["admin"], ids: 0, ruta: () => "/administracion/institucion/logotipo", maxBytes: 2 * MB + MB },
}

/** Una petición de escritura solo vale si su `Origin` es el sitio mismo (defensa contra CSRF, como en las acciones de servidor). */
export function origenPermitido(cabeceras: Pick<Headers, "get">): boolean {
  const origen = cabeceras.get("origin")
  if (!origen) return false
  const host = cabeceras.get("x-forwarded-host") ?? cabeceras.get("host")
  if (!host) return false
  try {
    return new URL(origen).host === host.split(",")[0].trim()
  } catch {
    return false
  }
}

export class ExcesoDeTamano extends Error {
  constructor() {
    super("El cuerpo supera el tamaño máximo.")
  }
}

/** Transforma el cuerpo en flujo, contando bytes: si pasa del máximo, aborta sin acumular nada en memoria. */
export function limitarBytes(max: number) {
  let total = 0
  let excedido = false
  const flujo = new TransformStream<Uint8Array, Uint8Array>({
    transform(trozo, controlador) {
      total += trozo.byteLength
      if (total > max) {
        excedido = true
        throw new ExcesoDeTamano()
      }
      controlador.enqueue(trozo)
    },
  })
  return { flujo, excedido: () => excedido }
}
