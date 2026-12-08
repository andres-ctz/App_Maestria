import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { TutorCursosLista } from "@/components/cursos/tutor-cursos"
import { listarCursosDeTutor } from "@/lib/cursos/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Mis cursos y asignaturas" }

export default async function TutorCursosPage() {
  const contexto = await prepararPagina("/tutor/cursos")
  if (!contexto) return <Provisional ruta="/tutor/cursos" />
  const lista = await listarCursosDeTutor()
  return (
    <>
      <PageHeader title="Mis cursos y asignaturas" description="Los cursos y asignaturas que tienes asignados, con sus estudiantes matriculados." />
      {lista.ok ? <TutorCursosLista cursos={lista.datos.cursos} /> : <ErrorCarga mensaje={lista.mensaje} />}
    </>
  )
}
