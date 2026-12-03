import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { MiEvaluacionDetalle } from "@/components/evaluaciones/estudiante-evaluaciones"
import { verMiEvaluacion } from "@/lib/evaluaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Evaluación" }

export default async function MiEvaluacionPage({ params }: { params: Promise<{ evaluacionId: string }> }) {
  const { evaluacionId } = await params
  const contexto = await prepararPagina(`/estudiante/evaluaciones/${encodeURIComponent(evaluacionId)}`)
  if (!contexto) return <Provisional ruta="/estudiante/evaluaciones" />
  const r = await verMiEvaluacion(evaluacionId)
  if (!r.ok && r.estado === 404) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href="/estudiante/evaluaciones" />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a mis evaluaciones
      </Button>
      {r.ok ? <MiEvaluacionDetalle evaluacion={r.datos.evaluacion} ahoraIso={new Date().toISOString()} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
