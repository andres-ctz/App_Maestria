import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ActividadDetalle } from "@/components/actividades/actividad-detalle"
import { actividadesDeAsignatura, entregasDeActividad, verActividadDeTutor } from "@/lib/actividades/api"
import { plazosDeActividad } from "@/lib/actividades/plazos-api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Actividad" }

export default async function TutorActividadPage({ params }: { params: Promise<{ asignaturaId: string; actividadId: string }> }) {
  const { asignaturaId, actividadId } = await params
  const contexto = await prepararPagina(`/tutor/actividades/${encodeURIComponent(asignaturaId)}/${encodeURIComponent(actividadId)}`)
  if (!contexto) return <Provisional ruta="/tutor/actividades" />
  const [r, entregas, asignatura, plazos] = await Promise.all([verActividadDeTutor(actividadId), entregasDeActividad(actividadId, true), actividadesDeAsignatura(asignaturaId), plazosDeActividad(actividadId, true)])
  if (!r.ok && r.estado === 404) notFound()
  // La actividad debe ser de la asignatura de la ruta: así la dirección no engaña sobre dónde estás.
  if (r.ok && r.datos.actividad.asignatura.id !== asignaturaId) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href={`/tutor/actividades/${encodeURIComponent(asignaturaId)}`} />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a las actividades de la asignatura
      </Button>
      {r.ok ? (
        <ActividadDetalle
          actividad={r.datos.actividad}
          entregas={entregas.ok ? entregas.datos : null}
          errorEntregas={entregas.ok ? null : entregas.mensaje}
          conjuntos={asignatura.ok ? asignatura.datos.conjuntosDisponibles : []}
          gestiona
          modoPlazos="tutor"
          plazos={plazos.ok ? plazos.datos : null}
          errorPlazos={plazos.ok ? null : plazos.mensaje}
        />
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
    </>
  )
}
