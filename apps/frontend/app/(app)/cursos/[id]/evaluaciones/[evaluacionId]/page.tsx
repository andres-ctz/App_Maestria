import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { EvaluacionDetalle } from "@/components/evaluaciones/evaluacion-detalle"
import { calificacionesDeEvaluacion, estadisticasDeEvaluacion, intentosDeEvaluacion, verEvaluacionDeGestion } from "@/lib/evaluaciones/api"
import { plazosDeEvaluacion } from "@/lib/actividades/plazos-api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Evaluación" }

/** Consulta de una evaluación para el administrador y el coordinador: configuración, preguntas e intentos, sin botones de escritura. */
export default async function CursoEvaluacionPage({ params }: { params: Promise<{ id: string; evaluacionId: string }> }) {
  const { id, evaluacionId } = await params
  const contexto = await prepararPagina(`/cursos/${encodeURIComponent(id)}/evaluaciones/${encodeURIComponent(evaluacionId)}`)
  if (!contexto) return <Provisional ruta="/cursos" />
  const [r, intentos, calificaciones, estadisticas, plazos] = await Promise.all([verEvaluacionDeGestion(evaluacionId), intentosDeEvaluacion(evaluacionId, false), calificacionesDeEvaluacion(evaluacionId, false), estadisticasDeEvaluacion(evaluacionId, false), plazosDeEvaluacion(evaluacionId, false)])
  if (!r.ok && r.estado === 404) notFound()
  // La evaluación debe ser del curso de la ruta.
  if (r.ok && r.datos.evaluacion.curso.id !== id) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href={`/cursos/${encodeURIComponent(id)}/evaluaciones`} />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a las evaluaciones del curso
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
          modoPlazos="gestion"
          gestiona={false}
          baseIntento={`/cursos/${encodeURIComponent(id)}/evaluaciones/${encodeURIComponent(evaluacionId)}/intentos`}
          baseEvaluaciones={`/cursos/${encodeURIComponent(id)}/evaluaciones`}
        />
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
    </>
  )
}
