/** Formato de las estadísticas de una evaluación (§11, fase C): 2 decimales, porcentajes y «—» cuando no hay datos. */
import { LOCALE } from "@/lib/config/region"
import type { PreguntaEstadisticaApi } from "@/lib/evaluaciones/tipos"

export const SIN_DATO = "—"

/** Nota o promedio con 2 decimales fijos («84,50»); «—» sin datos. */
export const textoNota2 = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? n.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : SIN_DATO)

/** Tasa de 0 a 1 como porcentaje sin decimales («75 %»); «—» sin datos. */
export const textoTasa = (t: number | null | undefined) => (typeof t === "number" && Number.isFinite(t) ? `${Math.round(t * 100)} %` : SIN_DATO)

/** Conteos de una pregunta: «3 de 4 correctas». */
export const textoConteo = (p: Pick<PreguntaEstadisticaApi, "correctas" | "presentada">) => (p.presentada > 0 ? `${p.correctas} de ${p.presentada}` : SIN_DATO)

export const hayDatosDePreguntas = (preguntas: PreguntaEstadisticaApi[]) => preguntas.some((p) => p.presentada > 0)
