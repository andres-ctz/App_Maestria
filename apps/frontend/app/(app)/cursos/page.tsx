import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { CursosLista } from "@/components/cursos/cursos-lista"
import { listarCursos } from "@/lib/cursos/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Cursos y asignaturas" }

export default async function CursosPage() {
  const contexto = await prepararPagina("/cursos")
  if (!contexto) return <Provisional ruta="/cursos" />
  // El backend limita al coordinador a los cursos de sus programas.
  const lista = await listarCursos()
  return (
    <>
      <PageHeader
        title="Cursos y asignaturas"
        description="Cada convocatoria tiene un curso. Entra en uno para ver y organizar sus módulos y asignaturas."
      />
      {lista.ok ? <CursosLista cursos={lista.datos.cursos} /> : <ErrorCarga mensaje={lista.mensaje} />}
    </>
  )
}
