import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { AdmisionesGestion } from "@/components/admisiones/admisiones-gestion"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { obtenerResumenAdmisiones } from "@/lib/admisiones/api"
import { listarConvocatorias } from "@/lib/convocatorias/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { Inbox } from "lucide-react"

export const metadata: Metadata = { title: "Admisiones y lista de espera" }

export default async function AdmisionesPage({ searchParams }: { searchParams: Promise<{ convocatoria?: string }> }) {
  const contexto = await prepararPagina("/admisiones")
  if (!contexto) return <Provisional ruta="/admisiones" />
  const [{ convocatoria }, lista] = await Promise.all([searchParams, listarConvocatorias()])
  const cabecera = (
    <PageHeader
      title="Admisiones y lista de espera"
      description="Decide la admisión de las postulaciones validadas, controla los cupos y gestiona la lista de espera y las ofertas de vacante."
    />
  )
  if (!lista.ok) {
    return (
      <>
        {cabecera}
        <ErrorCarga mensaje={lista.mensaje} />
      </>
    )
  }
  // El backend ya limita al coordinador a las convocatorias de sus programas. Un borrador no tiene postulaciones.
  const disponibles = lista.datos.filter((c) => c.estado !== "borrador")
  const elegida = disponibles.find((c) => c.id === convocatoria) ?? disponibles[0]
  if (!elegida) {
    return (
      <>
        {cabecera}
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Inbox />
            </EmptyMedia>
            <EmptyTitle>No hay convocatorias con postulaciones</EmptyTitle>
            <EmptyDescription>Cuando una convocatoria deje de ser un borrador podrás gestionar aquí sus admisiones.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </>
    )
  }
  const r = await obtenerResumenAdmisiones(elegida.id)
  return (
    <>
      {cabecera}
      {r.ok ? (
        <AdmisionesGestion
          convocatorias={disponibles.map((c) => ({ id: c.id, nombre: c.nombre, programa: c.programa.codigo }))}
          resumen={r.datos.admisiones}
          esAdministrador={contexto.puedeEditar}
        />
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
    </>
  )
}
