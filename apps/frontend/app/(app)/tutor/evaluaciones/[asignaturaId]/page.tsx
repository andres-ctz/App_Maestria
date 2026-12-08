import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TutorEvaluacionesAsignatura } from "@/components/evaluaciones/tutor-evaluaciones"
import { evaluacionesDeAsignatura } from "@/lib/evaluaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Evaluaciones de la asignatura" }

export default async function TutorEvaluacionesAsignaturaPage({ params }: { params: Promise<{ asignaturaId: string }> }) {
  const { asignaturaId } = await params
  const contexto = await prepararPagina(`/tutor/evaluaciones/${encodeURIComponent(asignaturaId)}`)
  if (!contexto) return <Provisional ruta="/tutor/evaluaciones" />
  const r = await evaluacionesDeAsignatura(asignaturaId)
  if (!r.ok && r.estado === 404) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href="/tutor/evaluaciones" />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a las evaluaciones
      </Button>
      {r.ok ? <TutorEvaluacionesAsignatura datos={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
