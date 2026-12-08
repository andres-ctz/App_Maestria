import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { ListaConfiguracionInicial } from "@/components/institucion/lista-configuracion-inicial"
import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { obtenerConfiguracionInicial } from "@/lib/institucion/api"

export const metadata: Metadata = { title: "Configuración inicial" }

/** Lista de comprobación de la configuración mínima (§18, D-373): solo administración. Informa, no bloquea (D-374). */
export default async function ConfiguracionInicialPage() {
  const contexto = await prepararPagina("/configuracion/inicial")
  if (!contexto) return <Provisional ruta="/configuracion/inicial" />
  const r = await obtenerConfiguracionInicial()
  return (
    <>
      <PageHeader
        title="Configuración inicial"
        description="Lo mínimo que conviene tener configurado antes de abrir convocatorias. Cada paso lleva a su pantalla; esta lista solo informa y no bloquea ninguna operación."
        actions={
          <Button variant="outline" className="min-h-11" render={<Link href="/configuracion" />}>
            <ArrowLeft data-icon="inline-start" />
            Configuración institucional
          </Button>
        }
      />
      {r.ok ? (
        <div className="flex flex-col gap-3">
          <p role="status" className="text-sm text-muted-foreground">
            {r.datos.completo ? "La configuración inicial está completa." : `Faltan ${r.datos.pasos.filter((p) => !p.completo).length} de ${r.datos.pasos.length} pasos.`}
          </p>
          <ListaConfiguracionInicial configuracion={r.datos} />
        </div>
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
    </>
  )
}
