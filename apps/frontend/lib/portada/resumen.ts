import { differenceInCalendarDays, parseISO } from "date-fns"
import type { ConvocatoriaPublica } from "@/lib/convocatorias/tipos"
import { etiquetaModalidad } from "@/lib/institucional/tipos"
import { programasMuestra, type ProgramaMuestra } from "@/lib/portada/contenido"

/** Convocatorias que la portada muestra: las abiertas primero (la que cierra antes, arriba) y luego las próximas. */
export function convocatoriasVigentes(convocatorias: ConvocatoriaPublica[]): ConvocatoriaPublica[] {
  const orden = { abierta: 0, proximamente: 1 } as const
  return convocatorias
    .filter((c): c is ConvocatoriaPublica & { estado: "abierta" | "proximamente" } => c.estado === "abierta" || c.estado === "proximamente")
    .sort(
      (a, b) =>
        orden[a.estado] - orden[b.estado] ||
        (a.estado === "abierta" ? a.cierrePostulaciones.localeCompare(b.cierrePostulaciones) : a.aperturaPostulaciones.localeCompare(b.aperturaPostulaciones)),
    )
}

export interface ResumenCatalogo {
  abiertas: number
  programas: number
  facultades: number
  /** Suma de cupos de las convocatorias abiertas. */
  cupos: number
}

/** Cifras reales de la franja: salen del catálogo, no se inventan. */
export function resumirCatalogo(convocatorias: ConvocatoriaPublica[]): ResumenCatalogo {
  const abiertas = convocatorias.filter((c) => c.estado === "abierta")
  return {
    abiertas: abiertas.length,
    programas: new Set(convocatorias.map((c) => c.programa.codigo)).size,
    facultades: new Set(convocatorias.map((c) => c.programa.facultad.id)).size,
    cupos: abiertas.reduce((suma, c) => suma + c.cupos, 0),
  }
}

export interface ProgramaPortada extends ProgramaMuestra {
  /** Verdadero si sale del catálogo real; falso si es de muestra. */
  real: boolean
}

/** «11 semanas» a partir de las fechas del curso (la más reciente de cada programa). */
export function duracionEnSemanas(inicio: string, fin: string): string {
  const dias = differenceInCalendarDays(parseISO(fin.slice(0, 10)), parseISO(inicio.slice(0, 10)))
  const semanas = Math.max(1, Math.round(dias / 7))
  return semanas === 1 ? "1 semana" : `${semanas} semanas`
}

/** Programas distintos del catálogo; si no hay ninguno, los de muestra (marcados como no reales). */
export function programasDelCatalogo(convocatorias: ConvocatoriaPublica[]): ProgramaPortada[] {
  const porCodigo = new Map<string, ConvocatoriaPublica>()
  for (const c of convocatorias) {
    const previa = porCodigo.get(c.programa.codigo)
    if (!previa || c.fechaInicio > previa.fechaInicio) porCodigo.set(c.programa.codigo, c)
  }
  if (porCodigo.size === 0) return programasMuestra.map((p) => ({ ...p, real: false }))
  return [...porCodigo.values()].map((c) => ({
    codigo: c.programa.codigo,
    nombre: c.programa.nombre,
    facultad: c.programa.facultad.nombre,
    modalidad: etiquetaModalidad[c.programa.modalidad],
    duracion: duracionEnSemanas(c.fechaInicio, c.fechaFin),
    real: true,
  }))
}
