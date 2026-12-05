import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TutorSeguimientoDetalle } from "@/components/seguimiento/tutor-detalle"
import { indiceGruposDeTutor } from "@/lib/grupos/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { idUsuarioBackend, idValido, verSeguimientoTutor } from "@/lib/seguimiento/api"

export const metadata: Metadata = { title: "Seguimiento del estudiante" }

export default async function TutorEstudiantePage({ params }: { params: Promise<{ matriculaId: string }> }) {
  const { matriculaId } = await params
  const contexto = await prepararPagina(`/tutor/estudiantes/${encodeURIComponent(matriculaId)}`)
  if (!contexto) return <Provisional ruta="/tutor" />
  if (!idValido(matriculaId)) notFound()
  const [r, usuarioId, indice] = await Promise.all([verSeguimientoTutor(matriculaId), idUsuarioBackend(), indiceGruposDeTutor()])
  if (!r.ok && r.estado === 404) notFound()
  // Las asignaturas del curso son opcionales en un registro: si no se pueden leer, el campo no aparece.
  const asignaturas = r.ok && indice.ok ? ((indice.datos.cursos ?? []).find((c) => c.id === r.datos.matricula.curso.id)?.asignaturas ?? []).map((a) => ({ id: a.id, nombre: a.nombre })) : []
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
