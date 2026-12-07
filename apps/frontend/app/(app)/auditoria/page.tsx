import type { Metadata } from "next"
import { AlertTriangle } from "lucide-react"
import { PageHeader } from "@/components/page-header"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { FormularioAuditoria, NotaAuditoria, ResultadoAuditoria } from "@/components/auditoria/auditoria-lista"
import { catalogoAuditoria, errorAccionCategoria, filtroDeConsulta, hrefAuditoria, listarAuditoria } from "@/lib/auditoria/api"
import { listarProgramas } from "@/lib/institucional/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Auditoría y trazabilidad" }

type Consulta = Record<string, string | string[] | undefined>

/** Auditoría (§16, D-326…D-341): consulta de solo lectura. El backend limita el alcance del coordinador. */
export default async function AuditoriaPage({ searchParams }: { searchParams: Promise<Consulta> }) {
  const contexto = await prepararPagina("/auditoria")
  if (!contexto) return <Provisional ruta="/auditoria" />
  const { filtro, errores } = filtroDeConsulta(await searchParams)
  const [catalogo, programas] = await Promise.all([catalogoAuditoria(), listarProgramas()])
  const errorAccion = catalogo.ok ? errorAccionCategoria(filtro, catalogo.datos) : null
  if (errorAccion) errores.accion = errorAccion
  const hayErrores = Object.keys(errores).length > 0
  const pagina = catalogo.ok && !hayErrores ? await listarAuditoria(filtro) : null

  return (
    <>
      <PageHeader title="Auditoría y trazabilidad" description="Registro de las operaciones importantes del sistema: quién hizo qué, cuándo y sobre qué." />
      <div className="flex flex-col gap-6">
        <NotaAuditoria alcance={catalogo.ok ? catalogo.datos.alcance : undefined} />
        {!catalogo.ok ? (
          <ErrorCarga mensaje={catalogo.mensaje} />
        ) : (
          <>
            {hayErrores && (
              <Alert variant="destructive" role="alert">
                <AlertTriangle />
                <AlertTitle>Revisa los filtros</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc pl-4">
                    {Object.values(errores).map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}
            <FormularioAuditoria filtro={filtro} errores={errores} catalogo={catalogo.datos} programas={programas.ok ? programas.datos.map((p) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre })) : []} />
            {pagina &&
              (pagina.ok ? (
                <ResultadoAuditoria pagina={pagina.datos} filtro={filtro} actual={hrefAuditoria(filtro)} />
              ) : pagina.estado === 400 ? (
                <Alert variant="destructive" role="alert">
                  <AlertTriangle />
                  <AlertTitle>No se pudo aplicar la consulta</AlertTitle>
                  <AlertDescription>{pagina.mensaje}</AlertDescription>
                </Alert>
              ) : (
                <ErrorCarga mensaje={pagina.mensaje} />
              ))}
          </>
        )}
      </div>
    </>
  )
}
