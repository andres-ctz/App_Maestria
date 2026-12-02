import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TutorActividadesAsignatura } from "@/components/actividades/tutor-actividades"
import { actividadesDeAsignatura } from "@/lib/actividades/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Actividades de la asignatura" }

export default async function TutorActividadesAsignaturaPage({ params }: { params: Promise<{ asignaturaId: string }> }) {
  const { asignaturaId } = await params
  const contexto = await prepararPagina(`/tutor/actividades/${encodeURIComponent(asignaturaId)}`)
  if (!contexto) return <Provisional ruta="/tutor/actividades" />
  const r = await actividadesDeAsignatura(asignaturaId)
  if (!r.ok && r.estado === 404) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href="/tutor/actividades" />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a las actividades
      </Button>
      {r.ok ? <TutorActividadesAsignatura datos={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
