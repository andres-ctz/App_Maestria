/**
 * Lógica pura de la revisión y la calificación de una evaluación (§11, fase B): qué intentos se pueden confirmar, cuándo hace falta
 * motivo, a quién se le puede registrar «No rendida» y cómo se escriben las notas. Sin dependencias de React ni de servidor.
 */
import {
  etiquetaBloqueoPublicacion,
  textoNota,
  textoPuntos,
  type BloqueoPublicacion,
  type CalificacionesDeEvaluacionApi,
  type EstadoCalificacionEstudiante,
  type EstudianteCalificacionApi,
  type IntentoDeCalificacionApi,
  type PreguntaRevisionApi,
} from "@/lib/evaluaciones/tipos"

/** Puntos para un campo de texto: con coma decimal, como se escriben en Ecuador (acepta también punto al leer). */
export const puntosATexto = (n: number): string => String(n).replace(".", ",")

/** Nota final del intento: «Pendiente de revisión» mientras queden abiertas sin revisar (o el intento siga en curso). */
export const textoNotaFinal = (n: number | null): string => (n === null ? "Pendiente de revisión" : `${textoNota(n)} de 100`)

/** D-211: solo se confirma un intento finalizado y con todas sus abiertas revisadas (su nota final existe). */
export function intentoElegible(i: Pick<IntentoDeCalificacionApi, "estado" | "notaFinal">): boolean {
  return i.estado === "finalizado" && i.notaFinal !== null
}

/** Por qué un intento no se puede elegir como el que cuenta (nulo si se puede). */
export function razonIntentoNoElegible(i: Pick<IntentoDeCalificacionApi, "estado" | "notaFinal" | "pendientes">): string | null {
  if (i.estado !== "finalizado") return "sigue en curso"
  if (i.notaFinal !== null) return null
  const n = i.pendientes ?? 0
  return n === 1 ? "tiene 1 pregunta abierta sin revisar" : `tiene ${n} preguntas abiertas sin revisar`
}

/** Texto de una opción del selector de intentos; los no elegibles llevan su explicación (no solo el color o el estado «deshabilitado»). */
export function etiquetaIntentoCalificacion(i: IntentoDeCalificacionApi): string {
  const razon = razonIntentoNoElegible(i)
  const fecha = i.finalizadoEn ? ` · ${i.finalizadoEn.texto}` : ""
  const nota = i.notaFinal !== null ? ` · ${textoNota(i.notaFinal)}/100` : ""
  return `Intento ${i.numero}${fecha}${nota}${i.cuenta ? " (el que cuenta)" : ""}${razon ? ` — no disponible: ${razon}` : ""}`
}

/** Intento con el que arranca el diálogo: el que ya cuenta; si no, el preseleccionado (D-198) y, si ninguno se puede elegir, ninguno. */
export function intentoInicialCalificacion(e: Pick<EstudianteCalificacionApi, "intentos" | "intentoPreseleccionadoId" | "calificacion">): string {
  const elegibles = new Set(e.intentos.filter(intentoElegible).map((i) => i.id))
  const cuenta = e.calificacion?.intentoId
  if (cuenta && elegibles.has(cuenta)) return cuenta
  if (e.intentoPreseleccionadoId && elegibles.has(e.intentoPreseleccionadoId)) return e.intentoPreseleccionadoId
  return ""
}

/** ¿Se puede abrir el diálogo de calificar? Hace falta algún intento y que no esté registrado como «No rendida». */
export function puedeCalificarEstudiante(e: Pick<EstudianteCalificacionApi, "intentos" | "calificacion">): boolean {
  return e.intentos.length > 0 && !e.calificacion?.noRendida
}

/**
 * ¿Hace falta motivo al confirmar el intento que cuenta? Calificación nueva: solo con las notas ya publicadas. Calificación
 * existente: al cambiar el intento (D-198) o tras publicar (D-197). El backend vuelve a exigirlo.
 */
export function exigeMotivoCalificacion(a: { tieneCalificacion: boolean; cambiaIntento: boolean; publicadas: boolean }): boolean {
  return a.publicadas || (a.tieneCalificacion && a.cambiaIntento)
}

/** I3: «Plazo abierto hasta…» solo con una extensión individual: su cierre efectivo es posterior al cierre general. */
export function tienePlazoExtendido(e: Pick<EstudianteCalificacionApi, "plazoAbierto" | "cierreEfectivo">, cierreGeneral: { iso: string }): boolean {
  return e.plazoAbierto && e.cierreEfectivo !== null && new Date(e.cierreEfectivo.iso).getTime() > new Date(cierreGeneral.iso).getTime()
}

/** D-216: «No rendida» solo para quien no tiene intentos ni calificación, con la evaluación cerrada. */
type SinRendir = Pick<EstudianteCalificacionApi, "estado"> & Partial<Pick<EstudianteCalificacionApi, "plazoAbierto">>

/** D-246: con su cierre efectivo todavía por llegar, la persona aún puede rendir: no se le registra «No rendida» (409 `plazo-abierto`). */
export function puedeRegistrarNoRendida(e: SinRendir, permisos: Pick<CalificacionesDeEvaluacionApi["permisos"], "registrarNoRendida">): boolean {
  return permisos.registrarNoRendida && e.estado === "sin_rendir" && !e.plazoAbierto
}

export const contarSinRendir = (estudiantes: SinRendir[]): number => estudiantes.filter((e) => e.estado === "sin_rendir" && !e.plazoAbierto).length

/** Texto del bloqueo de la publicación (D-197, D-211, D-212); nulo si se puede publicar. */
export const textoBloqueoPublicacion = (b: BloqueoPublicacion | null): string | null => (b ? (etiquetaBloqueoPublicacion[b] ?? null) : null)

/** Tono de la insignia de cada estado, siempre acompañada de su texto. */
export const tonoEstadoCalificacion: Record<EstadoCalificacionEstudiante, "success" | "warning" | "danger" | "neutral" | "info"> = {
  sin_rendir: "neutral",
  en_curso: "info",
  por_revisar: "warning",
  sin_calificar: "warning",
  calificada: "success",
  no_rendida: "danger",
}

/** Puntos con que arranca el formulario de una pregunta: la puntuación manual vigente o, en las cerradas, los automáticos (D-227). */
export function puntosInicialesPregunta(q: Pick<PreguntaRevisionApi, "tipo" | "puntuacion" | "puntosEfectivos">): string {
  if (q.puntuacion) return puntosATexto(q.puntuacion.puntos)
  if (q.puntosEfectivos !== null) return puntosATexto(q.puntosEfectivos)
  return ""
}

/** Resumen de puntos para la insignia de una pregunta: «3 de 5 pts» o «Pendiente · 5 pts». */
export function textoPuntosPregunta(q: Pick<PreguntaRevisionApi, "puntosEfectivos" | "puntos" | "pendiente">): string {
  if (q.puntosEfectivos === null) return q.pendiente ? `Pendiente · ${textoPuntos(q.puntos)} pts` : `${textoPuntos(q.puntos)} pts`
  return `${textoPuntos(q.puntosEfectivos)} de ${textoPuntos(q.puntos)} pts`
}

/** ¿Los puntos y el comentario escritos son los que ya están guardados? (para no enviar un cambio vacío) */
export function puntuacionSinCambios(q: Pick<PreguntaRevisionApi, "puntuacion">, puntos: number, comentario: string): boolean {
  const p = q.puntuacion
  return !!p && Math.round(p.puntos * 100) === Math.round(puntos * 100) && (p.comentario ?? "") === comentario.trim()
}
