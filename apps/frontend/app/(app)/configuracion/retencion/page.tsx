import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { PageHeader } from "@/components/page-header"
import { FormularioRetencion, ID_TITULO_PLAZOS } from "@/components/retencion/formulario-retencion"
import { QueNuncaSeBorra, UltimaEjecucion, VistaPrevia } from "@/components/retencion/secciones"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { obtenerPrevisualizacion, obtenerRetencion } from "@/lib/retencion/api"

export const metadata: Metadata = { title: "Retención de datos" }

/**
 * Retención de datos (§15.6, §23; D-394, D-400…D-414): solo administración. Plazos por tipo de dato, aplicación apagada por
 * defecto, vista previa y última ejecución. Sin backend (modo demostración) se muestra la pantalla provisional.
 */
export default async function RetencionPage() {
  const contexto = await prepararPagina("/configuracion/retencion")
  if (!contexto) return <Provisional ruta="/configuracion/retencion" />
  const [r, previa] = await Promise.all([obtenerRetencion(), obtenerPrevisualizacion()])
  return (
    <>
      <PageHeader
        title="Retención de datos"
        description="Cuánto tiempo se conservan los datos personales y de operación. Instalar el sistema no borra nada: la retención nace desactivada y sin plazos."
        actions={
          <Button variant="outline" className="min-h-11" render={<Link href="/configuracion" />}>
            <ArrowLeft data-icon="inline-start" />
            Configuración institucional
          </Button>
        }
      />
      {r.ok ? (
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 id={ID_TITULO_PLAZOS} tabIndex={-1} className="outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                  Plazos y aplicación
                </h2>
              </CardTitle>
              <CardDescription>Cada tipo de dato tiene su plazo; «Conservar (sin plazo)» lo guarda siempre. Se guarda todo junto.</CardDescription>
            </CardHeader>
            <CardContent>
              {/* Se vuelve a montar solo si cambia la versión guardada (guardado propio, otro administrador o recarga tras un conflicto). */}
              <FormularioRetencion key={r.datos.version} configuracion={r.datos} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Vista previa: qué se borraría hoy</h2>
              </CardTitle>
              <CardDescription>Con los plazos guardados, no con los que estés escribiendo.</CardDescription>
            </CardHeader>
            <CardContent>
              <VistaPrevia previsualizacion={previa.ok ? previa.datos : null} mensajeError={previa.ok ? undefined : previa.mensaje} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Última ejecución</h2>
              </CardTitle>
              <CardDescription>La tarea corre una vez al día, desde las 03:00 (hora de Ecuador), solo si la retención está activada.{r.datos.ultimoDiaEjecutado ? ` Último día ejecutado: ${r.datos.ultimoDiaEjecutado}.` : ""}</CardDescription>
            </CardHeader>
            <CardContent>
              <UltimaEjecucion configuracion={r.datos} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Qué se conserva siempre y sus límites</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <QueNuncaSeBorra />
            </CardContent>
          </Card>
        </div>
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
    </>
  )
}
