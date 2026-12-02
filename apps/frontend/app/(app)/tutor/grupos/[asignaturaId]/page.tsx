import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TutorGruposAsignatura } from "@/components/grupos/tutor-grupos"
import { gruposDeAsignatura } from "@/lib/grupos/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Grupos de la asignatura" }

export default async function TutorGruposAsignaturaPage({ params }: { params: Promise<{ asignaturaId: string }> }) {
  const { asignaturaId } = await params
  const contexto = await prepararPagina(`/tutor/grupos/${encodeURIComponent(asignaturaId)}`)
  if (!contexto) return <Provisional ruta="/tutor/grupos" />
  const r = await gruposDeAsignatura(asignaturaId)
  if (!r.ok && r.estado === 404) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href="/tutor/grupos" />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a los grupos
      </Button>
      {r.ok ? <TutorGruposAsignatura datos={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
