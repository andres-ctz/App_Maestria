import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { TutorActividadesIndice } from "@/components/actividades/tutor-actividades"
import { indiceActividadesDeTutor } from "@/lib/actividades/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Actividades" }

export default async function TutorActividadesPage() {
  const contexto = await prepararPagina("/tutor/actividades")
  if (!contexto) return <Provisional ruta="/tutor/actividades" />
  const r = await indiceActividadesDeTutor()
  return (
    <>
      <PageHeader title="Actividades" description="Elige una asignatura para crear sus actividades y ver las entregas de tus estudiantes." />
      {r.ok ? <TutorActividadesIndice cursos={r.datos.cursos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
