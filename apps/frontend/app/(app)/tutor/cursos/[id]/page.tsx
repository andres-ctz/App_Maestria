import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TutorCursoDetalle } from "@/components/cursos/tutor-cursos"
import { verCursoDeTutor } from "@/lib/cursos/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Curso" }

export default async function TutorCursoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const contexto = await prepararPagina(`/tutor/cursos/${encodeURIComponent(id)}`)
  if (!contexto) return <Provisional ruta="/tutor/cursos" />
  const r = await verCursoDeTutor(id)
  if (!r.ok && r.estado === 404) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href="/tutor/cursos" />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a mis cursos
      </Button>
      {r.ok ? <TutorCursoDetalle datos={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
