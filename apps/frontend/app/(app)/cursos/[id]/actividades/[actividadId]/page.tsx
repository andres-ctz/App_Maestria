import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ActividadDetalle } from "@/components/actividades/actividad-detalle"
import { entregasDeActividad, verActividadDeGestion } from "@/lib/actividades/api"
import { plazosDeActividad } from "@/lib/actividades/plazos-api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Actividad" }

/** Consulta de una actividad para el administrador y el coordinador: entregas y descargas, sin botones de escritura sobre la actividad (D-133, D-147); los plazos sí se resuelven y conceden aquí (D-168). */
export default async function CursoActividadPage({ params }: { params: Promise<{ id: string; actividadId: string }> }) {
  const { id, actividadId } = await params
  const contexto = await prepararPagina(`/cursos/${encodeURIComponent(id)}/actividades/${encodeURIComponent(actividadId)}`)
  if (!contexto) return <Provisional ruta="/cursos" />
  const [r, entregas, plazos] = await Promise.all([verActividadDeGestion(actividadId), entregasDeActividad(actividadId, false), plazosDeActividad(actividadId, false)])
  if (!r.ok && r.estado === 404) notFound()
  // La actividad debe ser del curso de la ruta.
  if (r.ok && r.datos.actividad.curso.id !== id) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href={`/cursos/${encodeURIComponent(id)}`} />}>
        <ArrowLeft data-icon="inline-start" />
        Volver al curso
      </Button>
      {r.ok ? (
        <ActividadDetalle
          actividad={r.datos.actividad}
          entregas={entregas.ok ? entregas.datos : null}
          errorEntregas={entregas.ok ? null : entregas.mensaje}
          conjuntos={[]}
          gestiona={false}
          modoPlazos="gestion"
          plazos={plazos.ok ? plazos.datos : null}
          errorPlazos={plazos.ok ? null : plazos.mensaje}
        />
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
    </>
  )
}
