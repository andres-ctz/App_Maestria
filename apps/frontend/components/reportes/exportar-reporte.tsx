import { Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FORMATOS_EXPORTACION, urlExportacionReporte, type FiltrosReporte, type FormatoExportacion } from "@/lib/reportes/tipos"

const ORDEN: FormatoExportacion[] = ["xlsx", "pdf"]

/**
 * Botones «Exportar Excel» y «Exportar PDF» (§17.3, D-345). Descargan con los filtros aplicados; el backend registra la exportación.
 * Si el total supera el límite técnico del formato (D-349) ese botón se deshabilita y se explica por qué.
 */
export function ExportarReporte({ tipo, titulo, filtros, total }: { tipo: string; titulo: string; filtros: FiltrosReporte; total: number }) {
  const excedidos = ORDEN.filter((f) => total > FORMATOS_EXPORTACION[f].limite)
  return (
    <>
      {ORDEN.map((formato) => {
        const { etiqueta, limite } = FORMATOS_EXPORTACION[formato]
        const nombre = `Exportar ${etiqueta} del reporte ${titulo}`
        return excedidos.includes(formato) ? (
          <Button key={formato} variant="outline" className="min-h-11" disabled aria-label={nombre} aria-describedby="exportar-limite">
            <Download data-icon="inline-start" />
            Exportar {etiqueta}
          </Button>
        ) : (
          <Button key={formato} variant="outline" className="min-h-11" render={<a href={urlExportacionReporte(tipo, formato, filtros)} download />} aria-label={nombre}>
            <Download data-icon="inline-start" />
            Exportar {etiqueta}
          </Button>
        )
      })}
      {excedidos.length > 0 && (
        <p id="exportar-limite" className="basis-full text-sm text-muted-foreground">
          Este reporte tiene {total} filas. {excedidos.map((f) => `${FORMATOS_EXPORTACION[f].etiqueta} admite hasta ${FORMATOS_EXPORTACION[f].limite}`).join(" y ")}: acota los filtros para exportar en {excedidos.length === 1 ? "ese formato" : "estos formatos"}.
        </p>
      )}
    </>
  )
}
