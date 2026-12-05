import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { TutorCalificacionesIndice, type PlanesPorAsignatura } from "@/components/calificaciones/tutor-calificaciones"
import { verPlanDeTutor } from "@/lib/calificaciones/api"
import { TEXTO_ESCALA } from "@/lib/config/calificaciones"
import { indiceEvaluacionesDeTutor } from "@/lib/evaluaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

const LOTE_CONSULTAS = 4

export const metadata: Metadata = { title: "Calificaciones" }

export default async function TutorCalificacionesPage() {
  const contexto = await prepararPagina("/tutor/calificaciones")
  if (!contexto) return <Provisional ruta="/tutor/calificaciones" />
  const r = await indiceEvaluacionesDeTutor()
  const planes: PlanesPorAsignatura = {}
  if (r.ok) {
    const asignaturas = r.datos.cursos.flatMap((c) => c.asignaturas)
    // Una llamada por asignatura, en lotes para no saturar el backend. Mejora futura: un endpoint de resumen en el backend que devuelva todos los planes del tutor en una sola llamada.
    for (let i = 0; i < asignaturas.length; i += LOTE_CONSULTAS) {
      await Promise.all(
        asignaturas.slice(i, i + LOTE_CONSULTAS).map(async (a) => {
          try {
            const p = await verPlanDeTutor(a.id)
            planes[a.id] = p.ok ? p.datos.plan : undefined
          } catch {
            planes[a.id] = undefined
          }
        }),
      )
    }
  }
  return (
    <>
      <PageHeader title="Calificaciones" description={`Elige una asignatura para ver su plan de calificación y ponderar sus actividades y evaluaciones. ${TEXTO_ESCALA}.`} />
      {r.ok ? <TutorCalificacionesIndice cursos={r.datos.cursos} planes={planes} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
