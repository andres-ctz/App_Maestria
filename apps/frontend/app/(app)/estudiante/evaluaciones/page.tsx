import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { MisEvaluacionesLista } from "@/components/evaluaciones/estudiante-evaluaciones"
import { listarMisEvaluaciones } from "@/lib/evaluaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Mis evaluaciones" }

export default async function MisEvaluacionesPage() {
  const contexto = await prepararPagina("/estudiante/evaluaciones")
  if (!contexto) return <Provisional ruta="/estudiante/evaluaciones" />
  const r = await listarMisEvaluaciones()
  return (
    <>
      <PageHeader title="Mis evaluaciones" description="Evaluaciones publicadas en las asignaturas de tu curso. Se rinden en línea, con tiempo limitado, dentro de su ventana de fechas." />
      {r.ok ? <MisEvaluacionesLista cursos={r.datos.cursos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
