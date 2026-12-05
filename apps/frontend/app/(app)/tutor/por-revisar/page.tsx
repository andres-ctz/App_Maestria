import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { BandejaPorRevisar } from "@/components/por-revisar/bandeja"
import { porRevisar } from "@/lib/evaluaciones/api"
import { leerTipoPorRevisar } from "@/lib/evaluaciones/por-revisar"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Por revisar" }

/** Bandeja del tutor (D-141, D-216, D-220): entregas de actividades y evaluaciones que esperan revisión, en las asignaturas que alcanza. */
export default async function PorRevisarPage({ searchParams }: { searchParams: Promise<{ tipo?: string | string[] }> }) {
  const contexto = await prepararPagina("/tutor/por-revisar")
  if (!contexto) return <Provisional ruta="/tutor/por-revisar" />
  const [{ tipo }, r] = await Promise.all([searchParams, porRevisar()])
  return (
    <>
      <PageHeader title="Por revisar" description="Entregas de actividades y evaluaciones de tus estudiantes que esperan tu revisión. Ábrelas para calificarlas." />
      {r.ok ? <BandejaPorRevisar datos={r.datos} tipo={leerTipoPorRevisar(tipo)} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
