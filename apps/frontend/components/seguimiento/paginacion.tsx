import Link from "next/link"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { hrefPaginaGestion, textoPagina, totalPaginas, type FiltrosGestion } from "@/lib/seguimiento/tipos"

/** Paginación de la lista de gestión (D-306): enlaces reales que conservan los filtros de la URL. Sin una sola página no se muestra. */
export function Paginacion({ ruta, filtros, pagina, total, tamano }: { ruta: string; filtros: Omit<FiltrosGestion, "pagina" | "tamano">; pagina: number; total: number; tamano: number }) {
  const paginas = totalPaginas(total, tamano)
  if (paginas <= 1 && pagina <= 1) return null
  return (
    <nav aria-label="Paginación de estudiantes" className="flex flex-wrap items-center justify-between gap-3">
      {pagina > 1 ? (
        <Button variant="outline" className="min-h-11" render={<Link href={hrefPaginaGestion(ruta, filtros, pagina - 1)} />}>
          <ChevronLeft data-icon="inline-start" />
          Anterior
        </Button>
      ) : (
        <Button variant="outline" className="min-h-11" disabled>
          <ChevronLeft data-icon="inline-start" />
          Anterior
        </Button>
      )}
      <span className="text-sm tabular-nums" aria-current="page">
        {textoPagina(pagina, total, tamano)}
      </span>
      {pagina < paginas ? (
        <Button variant="outline" className="min-h-11" render={<Link href={hrefPaginaGestion(ruta, filtros, pagina + 1)} />}>
          Siguiente
          <ChevronRight data-icon="inline-end" />
        </Button>
      ) : (
        <Button variant="outline" className="min-h-11" disabled>
          Siguiente
          <ChevronRight data-icon="inline-end" />
        </Button>
      )}
    </nav>
  )
}
