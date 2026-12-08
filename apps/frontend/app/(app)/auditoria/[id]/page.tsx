import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { CabeceraEvento, TablaDiferencias } from "@/components/auditoria/auditoria-detalle"
import { detalleAuditoria, volverSeguro } from "@/lib/auditoria/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Evento de auditoría" }

/** Detalle de un evento (D-340): página propia con los valores anterior y nuevo. */
export default async function EventoAuditoriaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ volver?: string | string[] }> }) {
  const { id } = await params
  const contexto = await prepararPagina(`/auditoria/${encodeURIComponent(id)}`)
  if (!contexto) return <Provisional ruta="/auditoria" />
  const volver = volverSeguro((await searchParams).volver)
  const r = await detalleAuditoria(id)
  if (!r.ok && r.estado === 404) notFound()
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href={volver} />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a la auditoría
      </Button>
      <PageHeader title="Evento de auditoría" description="Registro inalterable de una operación." />
      {r.ok ? (
        <div className="flex flex-col gap-6">
          <CabeceraEvento evento={r.datos.evento} />
          <section aria-labelledby="titulo-cambios" className="flex flex-col gap-3">
            <h2 id="titulo-cambios" className="text-lg font-semibold">
              Valores anterior y nuevo
            </h2>
            <TablaDiferencias anterior={r.datos.evento.valorAnterior} nuevo={r.datos.evento.valorNuevo} />
          </section>
        </div>
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
    </>
  )
}
