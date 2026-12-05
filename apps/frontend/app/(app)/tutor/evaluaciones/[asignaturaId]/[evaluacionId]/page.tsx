import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { EvaluacionDetalle } from "@/components/evaluaciones/evaluacion-detalle"
import { calificacionesDeEvaluacion, estadisticasDeEvaluacion, intentosDeEvaluacion, verEvaluacionDeTutor } from "@/lib/evaluaciones/api"
import { plazosDeEvaluacion } from "@/lib/actividades/plazos-api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Evaluación" }

export default async function TutorEvaluacionPage({ params }: { params: Promise<{ asignaturaId: string; evaluacionId: string }> }) {
  const { asignaturaId, evaluacionId } = await params
  const contexto = await prepararPagina(`/tutor/evaluaciones/${encodeURIComponent(asignaturaId)}/${encodeURIComponent(evaluacionId)}`)
  if (!contexto) return <Provisional ruta="/tutor/evaluaciones" />
  const [r, intentos, calificaciones, estadisticas, plazos] = await Promise.all([verEvaluacionDeTutor(evaluacionId), intentosDeEvaluacion(evaluacionId, true), calificacionesDeEvaluacion(evaluacionId, true), estadisticasDeEvaluacion(evaluacionId, true), plazosDeEvaluacion(evaluacionId, true)])
  if (!r.ok && r.estado === 404) notFound()
  // La evaluación debe ser de la asignatura de la ruta: así la dirección no engaña sobre dónde estás.
  if (r.ok && r.datos.evaluacion.asignatura.id !== asignaturaId) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href={`/tutor/evaluaciones/${encodeURIComponent(asignaturaId)}`} />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a las evaluaciones de la asignatura
      </Button>
      {r.ok ? (
        <EvaluacionDetalle
          evaluacion={r.datos.evaluacion}
          intentos={intentos.ok ? intentos.datos : null}
          errorIntentos={intentos.ok ? null : intentos.mensaje}
          calificaciones={calificaciones.ok ? calificaciones.datos : null}
          errorCalificaciones={calificaciones.ok ? null : calificaciones.mensaje}
          estadisticas={estadisticas.ok ? estadisticas.datos : null}
          errorEstadisticas={estadisticas.ok ? null : estadisticas.mensaje}
          plazos={plazos.ok ? plazos.datos : null}
          errorPlazos={plazos.ok ? null : plazos.mensaje}
          modoPlazos="tutor"
          gestiona
          baseIntento={`/tutor/evaluaciones/${encodeURIComponent(asignaturaId)}/${encodeURIComponent(evaluacionId)}/intentos`}
          baseEvaluaciones={`/tutor/evaluaciones/${encodeURIComponent(asignaturaId)}`}
        />
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
    </>
  )
}
