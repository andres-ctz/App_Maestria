import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { TutorEvaluacionesIndice } from "@/components/evaluaciones/tutor-evaluaciones"
import { indiceEvaluacionesDeTutor } from "@/lib/evaluaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Evaluaciones" }

export default async function TutorEvaluacionesPage() {
  const contexto = await prepararPagina("/tutor/evaluaciones")
  if (!contexto) return <Provisional ruta="/tutor/evaluaciones" />
  const r = await indiceEvaluacionesDeTutor()
  return (
    <>
      <PageHeader title="Evaluaciones" description="Elige una asignatura para armar su banco de preguntas, crear sus evaluaciones y ver los intentos de tus estudiantes." />
      {r.ok ? <TutorEvaluacionesIndice cursos={r.datos.cursos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
