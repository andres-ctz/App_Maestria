import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { ConvocatoriasTabla } from "@/components/convocatorias/convocatorias-tabla"
import { listarConvocatorias, listarTiposDocumento } from "@/lib/convocatorias/api"
import { listarProgramas } from "@/lib/institucional/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Convocatorias" }

export default async function ConvocatoriasPage() {
  const contexto = await prepararPagina("/convocatorias")
  if (!contexto) return <Provisional ruta="/convocatorias" />
  const esAdmin = contexto.sesion.rolActivo === "admin"

  // El backend limita al coordinador a sus programas (asignación activa) en las tres consultas.
  const [convocatorias, programas, tipos] = await Promise.all([listarConvocatorias(), listarProgramas(), listarTiposDocumento()])

  return (
    <>
      <PageHeader
        title="Convocatorias"
        description={
          esAdmin
            ? "Convocatorias por programa y período: fechas, cupos, requisitos y estado."
            : "Convocatorias de los programas que coordinas. Suspender, cancelar y duplicar son de la administración."
        }
      />
      {convocatorias.ok ? (
        <ConvocatoriasTabla
          convocatorias={convocatorias.datos}
          programas={programas.ok ? programas.datos : []}
          tiposDocumento={tipos.ok ? tipos.datos : []}
          esAdmin={esAdmin}
        />
      ) : (
        <ErrorCarga mensaje={convocatorias.mensaje} />
      )}
    </>
  )
}
