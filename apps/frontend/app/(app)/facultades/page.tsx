import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { FacultadesTabla } from "@/components/institucional/facultades-tabla"
import { listarFacultades } from "@/lib/institucional/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Facultades" }

export default async function FacultadesPage() {
  const contexto = await prepararPagina("/facultades")
  if (!contexto) return <Provisional ruta="/facultades" />
  const r = await listarFacultades()
  return (
    <>
      <PageHeader
        title="Facultades"
        description="Catálogo de facultades. No se eliminan; una facultad con programas activos no se puede desactivar."
      />
      {r.ok ? <FacultadesTabla facultades={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
