import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { EntregasPorRevisar } from "@/components/actividades/entregas-por-revisar"
import { entregasPorRevisar } from "@/lib/actividades/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Entregas por revisar" }

/** Bandeja del tutor (D-141): entregas sin calificar o con un intento posterior al que cuenta, en las asignaturas que alcanza. */
export default async function EntregasPage() {
  const contexto = await prepararPagina("/tutor/entregas")
  if (!contexto) return <Provisional ruta="/tutor/entregas" />
  const r = await entregasPorRevisar()
  return (
    <>
      <PageHeader title="Entregas por revisar" description="Entregas de tus estudiantes que esperan calificación. Abre la actividad para calificarlas." />
      {r.ok ? <EntregasPorRevisar entregas={r.datos.entregas} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
