import { format, parseISO } from "date-fns"
import { es } from "date-fns/locale"
import { FORMATO_FECHA, FORMATO_FECHA_HORA } from "@/lib/config/institucion"
import type { Identificacion } from "@/lib/types"

/** Fecha en formato DD/MM/AAAA (v0.3). Se puede pasar otro patrón para casos puntuales (por ejemplo "MMM"). */
export function formatDate(value: string, pattern = FORMATO_FECHA) {
  return format(parseISO(value), pattern, { locale: es })
}

export function formatDateTime(value: string) {
  return format(parseISO(value), FORMATO_FECHA_HORA, { locale: es })
}

const etiquetaIdentificacion: Record<Identificacion["tipo"], string> = {
  cedula: "Cédula",
  pasaporte: "Pasaporte",
}

export function formatIdentificacion(id: Identificacion) {
  return `${etiquetaIdentificacion[id.tipo]} ${id.numero}`
}
