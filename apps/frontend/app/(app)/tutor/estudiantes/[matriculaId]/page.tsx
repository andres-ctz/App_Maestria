import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TutorSeguimientoDetalle } from "@/components/seguimiento/tutor-detalle"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { asignaturasDelDetalle, destinoDetalle, idUsuarioBackend, idValido, verSeguimientoTutor } from "@/lib/seguimiento/api"

export const metadata: Metadata = { title: "Seguimiento del estudiante" }

export default async function TutorEstudiantePage({ params }: { params: Promise<{ matriculaId: string }> }) {
  const { matriculaId } = await params
  const contexto = await prepararPagina(`/tutor/estudiantes/${encodeURIComponent(matriculaId)}`)
  if (!contexto) return <Provisional ruta="/tutor" />
  if (!idValido(matriculaId)) notFound()
  const [r, usuarioId] = await Promise.all([verSeguimientoTutor(matriculaId), idUsuarioBackend()])
  const destino = destinoDetalle(r)
  if (destino === "no-encontrado") notFound()
  // El filtro de asignatura del formulario usa las asignaturas que ya trae el detalle (sin cargar el índice de grupos).
  const asignaturas = r.ok ? asignaturasDelDetalle(r.datos) : []
  return (
    <>
      <Button variant="ghost" className="min-h-11 self-start" render={<Link href="/tutor" />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a mis estudiantes
      </Button>
      {r.ok ? <TutorSeguimientoDetalle detalle={r.datos} usuarioId={usuarioId} asignaturas={asignaturas} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
