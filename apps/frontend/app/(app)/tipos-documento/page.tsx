import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { TiposDocumentoTabla } from "@/components/convocatorias/tipos-documento-tabla"
import { listarTiposDocumento } from "@/lib/convocatorias/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Tipos de documento" }

export default async function TiposDocumentoPage() {
  const contexto = await prepararPagina("/tipos-documento")
  if (!contexto) return <Provisional ruta="/tipos-documento" />
  const r = await listarTiposDocumento()
  return (
    <>
      <PageHeader
        title="Tipos de documento"
        description="Catálogo de documentos que las convocatorias pueden pedir como requisito. No se eliminan; se desactivan."
      />
      {r.ok ? <TiposDocumentoTabla tipos={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
