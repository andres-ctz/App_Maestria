import type { EvaluacionPorRevisarApi } from "@/lib/evaluaciones/tipos"

/** Filtro de la bandeja «Por revisar» (D-225): lista cerrada; cualquier otro valor equivale a «todo». */
export const TIPOS_POR_REVISAR = ["todo", "actividades", "evaluaciones"] as const
export type TipoPorRevisar = (typeof TIPOS_POR_REVISAR)[number]

export const etiquetaTipoPorRevisar: Record<TipoPorRevisar, string> = { todo: "Todo", actividades: "Actividades", evaluaciones: "Evaluaciones" }

/** Lee `?tipo=` (puede venir repetido) contra la lista cerrada. */
export function leerTipoPorRevisar(valor: string | string[] | undefined): TipoPorRevisar {
  const v = Array.isArray(valor) ? valor[0] : valor
  return (TIPOS_POR_REVISAR as readonly string[]).includes(v ?? "") ? (v as TipoPorRevisar) : "todo"
}

export type ElementoEvaluacionPorRevisar =
  | { clase: "individual"; clave: string; item: EvaluacionPorRevisarApi }
  | { clase: "sin-rendir"; clave: string; evaluacion: EvaluacionPorRevisarApi["evaluacion"]; asignatura: EvaluacionPorRevisarApi["asignatura"]; curso: EvaluacionPorRevisarApi["curso"]; estudiantes: number }

/**
 * Los «sin rendir» se agrupan por evaluación (D-226): «N estudiantes sin rendir». El grupo ocupa el lugar de su primer
 * elemento; el resto conserva el orden que manda el servidor.
 */
export function agruparPorRevisar(items: EvaluacionPorRevisarApi[]): ElementoEvaluacionPorRevisar[] {
  const salida: ElementoEvaluacionPorRevisar[] = []
  const grupos = new Map<string, Extract<ElementoEvaluacionPorRevisar, { clase: "sin-rendir" }>>()
  for (const item of items) {
    if (item.motivo !== "sin-rendir") {
      salida.push({ clase: "individual", clave: `${item.evaluacionId}:${item.matriculaId}`, item })
      continue
    }
    const g = grupos.get(item.evaluacionId)
    if (g) {
      g.estudiantes += 1
      continue
    }
    const nuevo = { clase: "sin-rendir" as const, clave: `sin-rendir:${item.evaluacionId}`, evaluacion: item.evaluacion, asignatura: item.asignatura, curso: item.curso, estudiantes: 1 }
    grupos.set(item.evaluacionId, nuevo)
    salida.push(nuevo)
  }
  return salida
}

export const textoSinRendir = (n: number) => (n === 1 ? "1 estudiante sin rendir" : `${n} estudiantes sin rendir`)

/** Revisión de un intento desde la bandeja. */
export const rutaIntentoTutor = (asignaturaId: string, evaluacionId: string, intentoId: string) =>
  `${rutaEvaluacionTutor(asignaturaId, evaluacionId)}/intentos/${encodeURIComponent(intentoId)}`

export const rutaEvaluacionTutor = (asignaturaId: string, evaluacionId: string) => `/tutor/evaluaciones/${encodeURIComponent(asignaturaId)}/${encodeURIComponent(evaluacionId)}`
