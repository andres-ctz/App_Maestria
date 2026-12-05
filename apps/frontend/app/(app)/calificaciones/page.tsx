import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { CalificacionesAdmin } from "@/components/calificaciones/calificaciones-admin"
import { listarPlantillas } from "@/lib/calificaciones/api"
import { listarCursos } from "@/lib/cursos/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { TEXTO_ESCALA } from "@/lib/config/calificaciones"

export const metadata: Metadata = { title: "Calificaciones" }

export default async function CalificacionesPage() {
  const contexto = await prepararPagina("/calificaciones")
  if (!contexto) return <Provisional ruta="/calificaciones" />
  const [r, cursos] = await Promise.all([listarPlantillas(), listarCursos()])
  return (
    <>
      <PageHeader title="Calificaciones" description={`Plantillas institucionales de calificación y cierres por curso. ${TEXTO_ESCALA}.`} />
      {r.ok ? <CalificacionesAdmin plantillas={r.datos.plantillas} cursos={cursos.ok ? cursos.datos.cursos : null} errorCursos={cursos.ok ? undefined : cursos.mensaje} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
