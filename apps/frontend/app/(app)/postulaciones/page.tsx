import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { PostulacionesRevision } from "@/components/postulaciones/postulaciones-revision"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { listarPostulaciones } from "@/lib/postulaciones/api"

export const metadata: Metadata = { title: "Postulaciones" }

export default async function PostulacionesPage() {
  const contexto = await prepararPagina("/postulaciones")
  if (!contexto) return <Provisional ruta="/postulaciones" />
  // El backend limita al coordinador a las postulaciones de sus programas.
  const r = await listarPostulaciones()
  return (
    <>
      <PageHeader
        title="Postulaciones"
        description={
          contexto.puedeEditar
            ? "Revisión de documentos, correcciones y validación de las postulaciones enviadas."
            : "Postulaciones de los programas que coordinas: revisa los documentos, pide correcciones y valida."
        }
      />
      {r.ok ? <PostulacionesRevision postulaciones={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
