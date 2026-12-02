import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CursoDetalle } from "@/components/cursos/curso-detalle"
import { verCurso } from "@/lib/cursos/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Curso" }

export default async function CursoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const ruta = `/cursos/${encodeURIComponent(id)}`
  const contexto = await prepararPagina(ruta)
  if (!contexto) return <Provisional ruta="/cursos" />
  const r = await verCurso(id)
  if (!r.ok && r.estado === 404) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href="/cursos" />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a los cursos
      </Button>
      {r.ok ? <CursoDetalle curso={r.datos.curso} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
