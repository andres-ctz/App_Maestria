import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { PeriodosTabla } from "@/components/institucional/periodos-tabla"
import { listarPeriodos } from "@/lib/institucional/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Períodos académicos" }

export default async function PeriodosPage() {
  const contexto = await prepararPagina("/periodos")
  if (!contexto) return <Provisional ruta="/periodos" />
  const r = await listarPeriodos()
  return (
    <>
      <PageHeader
        title="Períodos académicos"
        description={
          contexto.puedeEditar
            ? "Períodos con sus fechas y los programas asociados. No se eliminan; se desactivan con motivo."
            : "Períodos activos de los programas que coordinas."
        }
      />
      {r.ok ? <PeriodosTabla periodos={r.datos} puedeEditar={contexto.puedeEditar} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
