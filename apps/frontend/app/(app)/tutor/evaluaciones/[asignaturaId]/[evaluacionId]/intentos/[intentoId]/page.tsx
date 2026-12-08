import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { IntentoDetalleTutor } from "@/components/evaluaciones/intento-detalle"
import { verIntentoDeEvaluacion } from "@/lib/evaluaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Intento de evaluación" }

export default async function TutorIntentoPage({ params }: { params: Promise<{ asignaturaId: string; evaluacionId: string; intentoId: string }> }) {
  const { asignaturaId, evaluacionId, intentoId } = await params
  const ruta = `/tutor/evaluaciones/${encodeURIComponent(asignaturaId)}/${encodeURIComponent(evaluacionId)}`
  const contexto = await prepararPagina(`${ruta}/intentos/${encodeURIComponent(intentoId)}`)
  if (!contexto) return <Provisional ruta="/tutor/evaluaciones" />
  const r = await verIntentoDeEvaluacion(intentoId, true)
  if (!r.ok && r.estado === 404) notFound()
  if (r.ok && r.datos.intento.evaluacionId !== evaluacionId) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href={ruta} />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a la evaluación
      </Button>
      {r.ok ? <IntentoDetalleTutor intento={r.datos.intento} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
