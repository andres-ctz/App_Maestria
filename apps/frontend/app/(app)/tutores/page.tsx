import type { Metadata } from "next"
import Link from "next/link"
import { Download } from "lucide-react"
import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { AvisosPendientes, ResultadoReporte } from "@/components/reportes/reportes-vista"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { consultarReporte, paginaDeConsulta } from "@/lib/reportes/api"

export const metadata: Metadata = { title: "Tutores y asignaciones" }

const TIPO = "tutores"

/**
 * Tutores y asignaciones (D-430): consulta de solo lectura del reporte «Tutores» con el alcance del rol
 * (administración y coordinación). Las asignaciones se siguen gestionando en cada curso (D-093); la exportación está en Reportes.
 */
export default async function TutoresPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const contexto = await prepararPagina("/tutores")
  if (!contexto) return <Provisional ruta="/tutores" />
  const consulta = await searchParams
  const resultado = await consultarReporte(false, TIPO, {}, paginaDeConsulta(consulta.pagina))

  return (
    <>
      <PageHeader
        title="Tutores y asignaciones"
        description="Consulta de los tutores asignados a los cursos de tu alcance. Para asignar o cambiar un tutor, entra al curso."
        actions={
          <Button variant="outline" className="min-h-11" render={<Link href="/reportes/tutores" />}>
            <Download data-icon="inline-start" />
            Filtrar y exportar en Reportes
          </Button>
        }
      />
      <div className="flex min-w-0 flex-col gap-6">
        {resultado.ok ? (
          <>
            <AvisosPendientes pendientes={resultado.datos.pendientes} />
            <ResultadoReporte tipo={TIPO} datos={resultado.datos} filtros={{}} hrefPagina={(n) => (n > 1 ? `/tutores?pagina=${n}` : "/tutores")} />
          </>
        ) : (
          <ErrorCarga mensaje={resultado.mensaje} />
        )}
      </div>
    </>
  )
}
