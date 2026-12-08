import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { MiActividadDetalle } from "@/components/actividades/estudiante-detalle"
import { verMiActividad } from "@/lib/actividades/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Actividad" }

export default async function MiActividadPage({ params }: { params: Promise<{ actividadId: string }> }) {
  const { actividadId } = await params
  const contexto = await prepararPagina(`/estudiante/actividades/${encodeURIComponent(actividadId)}`)
  if (!contexto) return <Provisional ruta="/estudiante/actividades" />
  const r = await verMiActividad(actividadId)
  if (!r.ok && r.estado === 404) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href="/estudiante/actividades" />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a mis actividades
      </Button>
      {r.ok ? <MiActividadDetalle actividad={r.datos.actividad} ahoraIso={new Date().toISOString()} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
