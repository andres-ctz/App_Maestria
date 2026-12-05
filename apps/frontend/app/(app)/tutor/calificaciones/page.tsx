import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { TutorCalificacionesIndice, type PlanesPorAsignatura } from "@/components/calificaciones/tutor-calificaciones"
import { verPlanDeTutor } from "@/lib/calificaciones/api"
import { TEXTO_ESCALA } from "@/lib/config/calificaciones"
import { indiceEvaluacionesDeTutor } from "@/lib/evaluaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Calificaciones" }

export default async function TutorCalificacionesPage() {
  const contexto = await prepararPagina("/tutor/calificaciones")
  if (!contexto) return <Provisional ruta="/tutor/calificaciones" />
  const r = await indiceEvaluacionesDeTutor()
  const planes: PlanesPorAsignatura = {}
  if (r.ok) {
    const asignaturas = r.datos.cursos.flatMap((c) => c.asignaturas)
    await Promise.all(
      asignaturas.map(async (a) => {
        const p = await verPlanDeTutor(a.id)
        planes[a.id] = p.ok ? p.datos.plan : undefined
      }),
    )
  }
  return (
    <>
      <PageHeader title="Calificaciones" description={`Elige una asignatura para ver su plan de calificación y ponderar sus actividades y evaluaciones. ${TEXTO_ESCALA}.`} />
      {r.ok ? <TutorCalificacionesIndice cursos={r.datos.cursos} planes={planes} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
