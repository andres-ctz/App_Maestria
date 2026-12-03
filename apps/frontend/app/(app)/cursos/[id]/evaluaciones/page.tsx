import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { EvaluacionesCurso } from "@/components/evaluaciones/evaluaciones-curso"
import { evaluacionesDeCurso } from "@/lib/evaluaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Evaluaciones del curso" }

/** Consulta de las evaluaciones de un curso para el administrador y el coordinador: sin ningún botón de escritura (D-182, D-204). */
export default async function CursoEvaluacionesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const contexto = await prepararPagina(`/cursos/${encodeURIComponent(id)}/evaluaciones`)
  if (!contexto) return <Provisional ruta="/cursos" />
  const r = await evaluacionesDeCurso(id)
  if (!r.ok && r.estado === 404) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href={`/cursos/${encodeURIComponent(id)}`} />}>
        <ArrowLeft data-icon="inline-start" />
        Volver al curso
      </Button>
      {r.ok ? <EvaluacionesCurso datos={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
