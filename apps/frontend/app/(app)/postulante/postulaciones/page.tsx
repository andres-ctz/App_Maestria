import type { Metadata } from "next"
import Link from "next/link"
import { PageHeader } from "@/components/page-header"
import { MisPostulaciones } from "@/components/postulaciones/mis-postulaciones"
import { Button } from "@/components/ui/button"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { listarMisPostulaciones } from "@/lib/postulaciones/api"

export const metadata: Metadata = { title: "Mis postulaciones" }

export default async function MisPostulacionesPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const contexto = await prepararPagina("/postulante/postulaciones")
  if (!contexto) return <Provisional ruta="/postulante/postulaciones" />
  const [{ p }, r] = await Promise.all([searchParams, listarMisPostulaciones()])
  return (
    <>
      <PageHeader
        title="Mis postulaciones"
        description="Sube los documentos que pide cada convocatoria y envía tu postulación antes del cierre."
        actions={
          <Button variant="outline" render={<Link href="/catalogo" />}>
            Ver convocatorias
          </Button>
        }
      />
      {r.ok ? <MisPostulaciones postulaciones={r.datos} inicial={p} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
