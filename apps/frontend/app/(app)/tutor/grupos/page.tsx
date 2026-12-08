import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { TutorGruposIndice } from "@/components/grupos/tutor-grupos"
import { indiceGruposDeTutor } from "@/lib/grupos/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Grupos" }

export default async function TutorGruposPage() {
  const contexto = await prepararPagina("/tutor/grupos")
  if (!contexto) return <Provisional ruta="/tutor/grupos" />
  const r = await indiceGruposDeTutor()
  return (
    <>
      <PageHeader title="Grupos" description="Elige una asignatura para organizar sus grupos de estudiantes." />
      {r.ok ? <TutorGruposIndice cursos={r.datos.cursos ?? []} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
