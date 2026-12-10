import { ETIQUETA_ZONA } from "@/lib/config/region"
import type { Metadata } from "next"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/page-header"
import { AVISO_PENDIENTE, IndiceReportes } from "@/components/reportes/reportes-vista"
import { catalogoReportes } from "@/lib/reportes/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Reportes" }

/** Reportes (§17, D-345…D-356). Administración y coordinación usan /reportes; el tutor, /tutor/reportes. El estudiante (D-355) solo ve enlaces a lo existente. */
export default async function ReportesPage() {
  const contexto = await prepararPagina("/reportes")
  if (!contexto) return <Provisional ruta="/reportes" />
  const rol = contexto.sesion.rolActivo

  if (rol === "postulante") {
    return (
      <>
        <PageHeader title="Reportes" description="Los documentos e información que te corresponden como estudiante." />
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <li className="flex flex-col gap-2 rounded-tarjeta esmerilado p-4">
            <h2 className="font-medium">Comprobante de matrícula</h2>
            <p className="text-sm text-muted-foreground">Descárgalo desde la página de tu curso.</p>
            <Button variant="outline" className="mt-auto min-h-11" render={<Link href="/estudiante" />}>
              Ir a mi curso
            </Button>
          </li>
          <li className="flex flex-col gap-2 rounded-tarjeta esmerilado p-4">
            <h2 className="font-medium">Calificaciones publicadas</h2>
            <p className="text-sm text-muted-foreground">Las notas de tus asignaturas, de 0 a 100.</p>
            <Button variant="outline" className="mt-auto min-h-11" render={<Link href="/estudiante/calificaciones" />}>
              Ver calificaciones
            </Button>
          </li>
          <li className="flex flex-col gap-2 rounded-tarjeta esmerilado p-4">
            <h2 className="font-medium">Reporte final</h2>
            <p className="text-sm text-muted-foreground">{AVISO_PENDIENTE}: depende del promedio final del curso.</p>
          </li>
        </ul>
      </>
    )
  }

  const catalogo = await catalogoReportes(rol === "tutor")
  return (
    <>
      <PageHeader title="Reportes" description={`Consulta de datos según tu alcance. Fechas en DD/MM/AAAA, ${ETIQUETA_ZONA}.`} />
      {catalogo.ok ? <IndiceReportes reportes={catalogo.datos.reportes} /> : <ErrorCarga mensaje={catalogo.mensaje} />}
    </>
  )
}
