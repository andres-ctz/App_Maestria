import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { BancoPreguntas, type AsignaturaOrigen } from "@/components/evaluaciones/banco"
import { bancoDeAsignatura, indiceEvaluacionesDeTutor } from "@/lib/evaluaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Banco de preguntas" }

export default async function TutorBancoPage({ params, searchParams }: { params: Promise<{ asignaturaId: string }>; searchParams: Promise<{ archivadas?: string }> }) {
  const { asignaturaId } = await params
  const { archivadas } = await searchParams
  const contexto = await prepararPagina(`/tutor/evaluaciones/${encodeURIComponent(asignaturaId)}/banco`)
  if (!contexto) return <Provisional ruta="/tutor/evaluaciones" />
  const mostrarArchivadas = archivadas === "true"
  const [r, indice] = await Promise.all([bancoDeAsignatura(asignaturaId, mostrarArchivadas), indiceEvaluacionesDeTutor()])
  if (!r.ok && r.estado === 404) notFound()
  // Solo las demás asignaturas que el tutor alcanza: de ellas puede copiar preguntas.
  const otras: AsignaturaOrigen[] = indice.ok ? indice.datos.cursos.flatMap((c) => c.asignaturas.filter((a) => a.id !== asignaturaId).map((a) => ({ id: a.id, nombre: a.nombre, curso: c.nombre }))) : []
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href={`/tutor/evaluaciones/${encodeURIComponent(asignaturaId)}`} />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a las evaluaciones de la asignatura
      </Button>
      {r.ok ? <BancoPreguntas banco={r.datos} mostrandoArchivadas={mostrarArchivadas} otras={otras} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
