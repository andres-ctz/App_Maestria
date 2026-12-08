import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { IntentoEstudiante } from "@/components/evaluaciones/rendicion"
import { verMiIntento } from "@/lib/evaluaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Intento de evaluación" }

/** Rendición y revisión de un intento propio. Al leerlo, el backend cierra el intento si su tiempo ya se agotó. */
export default async function MiIntentoPage({ params }: { params: Promise<{ evaluacionId: string; intentoId: string }> }) {
  const { evaluacionId, intentoId } = await params
  const ruta = `/estudiante/evaluaciones/${encodeURIComponent(evaluacionId)}`
  const contexto = await prepararPagina(`${ruta}/intentos/${encodeURIComponent(intentoId)}`)
  if (!contexto) return <Provisional ruta="/estudiante/evaluaciones" />
  const r = await verMiIntento(intentoId)
  if (!r.ok && r.estado === 404) notFound()
  if (r.ok && r.datos.intento.evaluacionId !== evaluacionId) notFound()
  return (
    <>
      {!r.ok && (
        <Button variant="ghost" size="sm" className="self-start" render={<Link href={ruta} />}>
          <ArrowLeft data-icon="inline-start" />
          Volver a la evaluación
        </Button>
      )}
      {r.ok ? <IntentoEstudiante vista={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
