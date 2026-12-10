import { differenceInCalendarDays, parseISO } from "date-fns"
import { etiquetaEstadoPublico, type ConvocatoriaPublica, type EstadoPublico } from "@/lib/convocatorias/tipos"

/** Tono de la pastilla de cada estado público; lo comparten el catálogo y la portada. */
export const tonoEstadoPublico: Record<EstadoPublico, "success" | "info" | "warning" | "neutral"> = {
  proximamente: "info",
  abierta: "success",
  preparacion: "warning",
  en_curso: "neutral",
  cerrada: "neutral",
}

/** Plazo grande de la fila: días hasta el cierre (abierta) o hasta la apertura (próximamente). */
export function plazoDe(c: ConvocatoriaPublica, hoy: string): { numero: number | null; texto: string; lectura: string } {
  const dias = (fecha: string) => differenceInCalendarDays(parseISO(fecha.slice(0, 10)), parseISO(hoy))
  if (c.estado === "abierta") {
    const d = dias(c.cierrePostulaciones)
    if (d === 0) return { numero: null, texto: "Cierra hoy", lectura: "Cierra hoy" }
    if (d > 0) {
      const texto = d === 1 ? "día para el cierre" : "días para el cierre"
      return { numero: d, texto, lectura: `${d} ${texto}` }
    }
  }
  if (c.estado === "proximamente") {
    const d = dias(c.aperturaPostulaciones)
    if (d === 0) return { numero: null, texto: "Abre hoy", lectura: "Abre hoy" }
    if (d > 0) {
      const texto = d === 1 ? "día para la apertura" : "días para la apertura"
      return { numero: d, texto, lectura: `${d} ${texto}` }
    }
  }
  return { numero: null, texto: etiquetaEstadoPublico[c.estado], lectura: etiquetaEstadoPublico[c.estado] }
}
