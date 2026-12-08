/**
 * Pedido de eliminación de datos personales (D-411): tipos del diagnóstico, lectura defensiva y textos. Sin dependencias de
 * servidor, para usarse también en el navegador.
 */

export type CodigoImpedimento = "ya-anonimizada" | "cuenta-protegida" | "rol-institucional" | "matricula-vigente" | "postulacion-en-curso"

export interface Impedimento {
  codigo: string
  mensaje: string
}

export const CLAVES_BORRADO = ["contactosEmergencia", "sesiones", "enlacesCuenta", "preferencias", "notificaciones", "archivosEliminados", "postulacionesAnonimizadas"] as const
export type ClaveBorrado = (typeof CLAVES_BORRADO)[number]

export const CLAVES_CONSERVA = ["matriculas", "entregas", "comprobantes", "documentosDeAdmision"] as const
export type ClaveConserva = (typeof CLAVES_CONSERVA)[number]

export interface DiagnosticoAnonimizacion {
  usuario: { id: string; nombres: string; apellidos: string; correo: string; numeroIdentificacion: string }
  permitido: boolean
  impedimentos: Impedimento[]
  seBorrara: Record<ClaveBorrado, number>
  seConserva: Record<ClaveConserva, number>
  limites: string[]
}

export const ETIQUETA_BORRADO: Record<ClaveBorrado, string> = {
  contactosEmergencia: "Contactos de emergencia",
  sesiones: "Sesiones abiertas",
  enlacesCuenta: "Enlaces de cuenta",
  preferencias: "Preferencias de notificación",
  notificaciones: "Notificaciones",
  archivosEliminados: "Archivos de postulaciones sin matrícula",
  postulacionesAnonimizadas: "Postulaciones cuyos datos enviados se anonimizan",
}

export const ETIQUETA_CONSERVA: Record<ClaveConserva, string> = {
  matriculas: "Matrículas y notas",
  entregas: "Entregas de actividades y evaluaciones",
  comprobantes: "Comprobantes de matrícula",
  documentosDeAdmision: "Documentos de admisión de postulaciones con matrícula",
}

const objeto = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
const contador = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : 0)

export function aDiagnostico(x: unknown): DiagnosticoAnonimizacion | null {
  const o = objeto(x)
  const u = o && objeto(o.usuario)
  if (!o || !u || typeof o.permitido !== "boolean" || !Array.isArray(o.impedimentos)) return null
  if (typeof u.id !== "string" || typeof u.nombres !== "string" || typeof u.apellidos !== "string" || typeof u.correo !== "string" || typeof u.numeroIdentificacion !== "string") return null
  const impedimentos: Impedimento[] = []
  for (const i of o.impedimentos) {
    const q = objeto(i)
    if (q && typeof q.codigo === "string" && typeof q.mensaje === "string") impedimentos.push({ codigo: q.codigo, mensaje: q.mensaje })
  }
  const b = objeto(o.seBorrara) ?? {}
  const c = objeto(o.seConserva) ?? {}
  const seBorrara = {} as Record<ClaveBorrado, number>
  for (const k of CLAVES_BORRADO) seBorrara[k] = contador(b[k])
  const seConserva = {} as Record<ClaveConserva, number>
  for (const k of CLAVES_CONSERVA) seConserva[k] = contador(c[k])
  return {
    usuario: { id: u.id, nombres: u.nombres, apellidos: u.apellidos, correo: u.correo, numeroIdentificacion: u.numeroIdentificacion },
    // Un diagnóstico con impedimentos nunca se trata como permitido, aunque la bandera diga otra cosa.
    permitido: o.permitido && impedimentos.length === 0,
    impedimentos,
    seBorrara,
    seConserva,
    limites: Array.isArray(o.limites) ? o.limites.filter((l): l is string => typeof l === "string") : [],
  }
}

/** Misma regla que el backend: sin distinguir mayúsculas ni espacios de los extremos. */
export function confirmacionCoincide(escrito: string, numeroIdentificacion: string): boolean {
  const e = escrito.trim().toLowerCase()
  return e !== "" && e === numeroIdentificacion.trim().toLowerCase()
}

export const MOTIVO_MAX = 500

/** Errores en español del pedido; `null` si se puede enviar. */
export function validarPedido(motivo: string, confirmacion: string, numeroIdentificacion: string): string | null {
  if (motivo.trim() === "") return "Escribe el motivo del pedido."
  if (motivo.trim().length > MOTIVO_MAX) return `El motivo admite hasta ${MOTIVO_MAX} caracteres.`
  if (!confirmacionCoincide(confirmacion, numeroIdentificacion)) return "Escribe la identificación de la persona tal como aparece para confirmar."
  return null
}
