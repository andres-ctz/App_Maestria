import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/page-header"
import { PlanAsignatura } from "@/components/calificaciones/plan-asignatura"
import { verPlanDeTutor, verCalculoDeTutor, verCierresDeTutor } from "@/lib/calificaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Plan de calificación" }

export default async function TutorPlanAsignaturaPage({ params }: { params: Promise<{ asignaturaId: string }> }) {
  const { asignaturaId } = await params
  const contexto = await prepararPagina(`/tutor/calificaciones/${encodeURIComponent(asignaturaId)}`)
  if (!contexto) return <Provisional ruta="/tutor/calificaciones" />
  const r = await verPlanDeTutor(asignaturaId)
  if (!r.ok && r.estado === 404) notFound()
  const [c, h] = r.ok ? await Promise.all([verCalculoDeTutor(asignaturaId), verCierresDeTutor(asignaturaId)]) : [null, null]
  return (
    <>
      <Button variant="ghost" size="sm" className="min-h-11 self-start" render={<Link href="/tutor/calificaciones" />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a las calificaciones
      </Button>
      {r.ok ? (
        <>
          <PageHeader title={`Plan de calificación de ${r.datos.asignatura.nombre}`} description={r.datos.asignatura.curso} />
          <PlanAsignatura vista={r.datos} modo="tutor" calculo={c?.ok ? c.datos : null} errorCalculo={c && !c.ok ? c.mensaje : undefined} historial={h?.ok ? h.datos : null} errorHistorial={h && !h.ok ? h.mensaje : undefined} />
        </>
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
    </>
  )
}
