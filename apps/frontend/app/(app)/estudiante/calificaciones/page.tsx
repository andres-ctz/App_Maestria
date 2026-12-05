import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { MisCalificacionesVista } from "@/components/calificaciones/estudiante-calificaciones"
import { listarMisCalificaciones } from "@/lib/calificaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Mis calificaciones" }

export default async function MisCalificacionesPage() {
  const contexto = await prepararPagina("/estudiante/calificaciones")
  if (!contexto) return <Provisional ruta="/estudiante/calificaciones" />
  const r = await listarMisCalificaciones()
  return (
    <>
      <PageHeader title="Mis calificaciones" description="Calificaciones publicadas de tus asignaturas, en la escala de 0 a 100. La nota mínima de aprobación es 70." />
      {r.ok ? <MisCalificacionesVista cursos={r.datos.cursos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
