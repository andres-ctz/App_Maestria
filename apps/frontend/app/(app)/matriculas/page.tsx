import type { Metadata } from "next"
import { Inbox } from "lucide-react"
import { PageHeader } from "@/components/page-header"
import { MatriculasGestion } from "@/components/matriculas/matriculas-gestion"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { listarConvocatorias } from "@/lib/convocatorias/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { listarCandidatas, listarMatriculas } from "@/lib/matriculas/api"

export const metadata: Metadata = { title: "Matrículas" }

export default async function MatriculasPage({ searchParams }: { searchParams: Promise<{ convocatoria?: string }> }) {
  const contexto = await prepararPagina("/matriculas")
  if (!contexto) return <Provisional ruta="/matriculas" />
  const [{ convocatoria }, lista] = await Promise.all([searchParams, listarConvocatorias()])
  const cabecera = (
    <PageHeader
      title="Matrículas"
      description="Registra la matrícula de las postulaciones admitidas con cupo vigente, descarga su comprobante y gestiona los retiros."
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
            <EmptyDescription>Cuando una convocatoria deje de ser un borrador podrás gestionar aquí sus matrículas.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </>
    )
  }
  const [candidatas, matriculas] = await Promise.all([listarCandidatas(elegida.id), listarMatriculas(elegida.id)])
  return (
    <>
      {cabecera}
      {candidatas.ok && matriculas.ok ? (
        <MatriculasGestion
          convocatorias={disponibles.map((c) => ({ id: c.id, nombre: c.nombre, programa: c.programa.codigo }))}
          candidatas={candidatas.datos}
          matriculas={matriculas.datos.matriculas}
        />
      ) : (
        <ErrorCarga mensaje={(!candidatas.ok ? candidatas.mensaje : !matriculas.ok ? matriculas.mensaje : "")} />
      )}
    </>
  )
}
