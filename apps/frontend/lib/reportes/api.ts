import { llamarApi } from "@/lib/api/servidor"
import { parametrosReporte, type DefinicionReporteApi, type FiltrosReporte, type PaginaReporteApi } from "@/lib/reportes/tipos"

export * from "@/lib/reportes/tipos"

/** El tutor consulta sus reportes por `/tutor/reportes`; administración y coordinación por `/reportes` (D-356). */
const base = (esTutor: boolean) => (esTutor ? "/tutor/reportes" : "/reportes")

export const catalogoReportes = (esTutor: boolean) => llamarApi<{ reportes: DefinicionReporteApi[] }>(base(esTutor))

export function consultarReporte(esTutor: boolean, tipo: string, filtros: FiltrosReporte, pagina: number) {
  const q = parametrosReporte(filtros, pagina).toString()
  return llamarApi<PaginaReporteApi>(`${base(esTutor)}/${encodeURIComponent(tipo)}${q ? `?${q}` : ""}`)
}
