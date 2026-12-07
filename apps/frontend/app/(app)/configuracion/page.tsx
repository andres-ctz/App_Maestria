import type { Metadata } from "next"
import Link from "next/link"
import { Archive, Bell, ClipboardList } from "lucide-react"
import { AvisoConfiguracionInicial } from "@/components/institucion/aviso-configuracion-inicial"
import { FormularioDatosInstitucion, ID_TITULO_DATOS } from "@/components/institucion/formulario-datos"
import { ID_TITULO_COLORES, SeccionColores } from "@/components/institucion/seccion-colores"
import { ID_TITULO_LOGOTIPO, SeccionLogotipo } from "@/components/institucion/seccion-logotipo"
import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { formularioDesde, obtenerConfiguracionAdministracion } from "@/lib/institucion/api"

export const metadata: Metadata = { title: "Configuración institucional" }

/**
 * Configuración institucional (§3.1, §3.2; D-360…D-377): solo administración. Datos, logotipo y colores (§3.3, D-368, D-386). Sin backend (modo demostración) se muestra la pantalla provisional.
 */
export default async function ConfiguracionPage() {
  const contexto = await prepararPagina("/configuracion")
  if (!contexto) return <Provisional ruta="/configuracion" />
  const r = await obtenerConfiguracionAdministracion()
  return (
    <>
      <PageHeader
        title="Configuración institucional"
        description="Nombre, contacto y logotipo de la institución. Se muestran en la plataforma y se usan en los documentos y reportes que se generen desde ahora; los documentos ya emitidos no cambian."
        actions={
          <>
            <Button variant="outline" className="min-h-11" render={<Link href="/configuracion/inicial" />}>
              <ClipboardList data-icon="inline-start" />
              Configuración inicial
            </Button>
            <Button variant="outline" className="min-h-11" render={<Link href="/configuracion/retencion" />}>
              <Archive data-icon="inline-start" />
              Retención de datos
            </Button>
            <Button variant="outline" className="min-h-11" render={<Link href="/notificaciones?vista=configuracion" />}>
              <Bell data-icon="inline-start" />
              Tipos de notificación
            </Button>
          </>
        }
      />
      <AvisoConfiguracionInicial />
      {r.ok ? (
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 id={ID_TITULO_DATOS} tabIndex={-1} className="outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                  Información institucional
                </h2>
              </CardTitle>
              <CardDescription>Los campos marcados con * son obligatorios.</CardDescription>
            </CardHeader>
            <CardContent>
              {/* Se vuelve a montar solo si cambian los datos (otro administrador, o recarga tras un conflicto), no al subir un logotipo. */}
              <FormularioDatosInstitucion key={JSON.stringify(formularioDesde(r.datos))} configuracion={r.datos} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 id={ID_TITULO_LOGOTIPO} tabIndex={-1} className="outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                  Logotipo
                </h2>
              </CardTitle>
              <CardDescription>Se ve en el menú, el inicio de sesión, el catálogo y la cabecera de los documentos nuevos.</CardDescription>
            </CardHeader>
            <CardContent>
              <SeccionLogotipo configuracion={r.datos} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 id={ID_TITULO_COLORES} tabIndex={-1} className="outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                  Colores
                </h2>
              </CardTitle>
              <CardDescription>Sin colores se usa el tema predeterminado. Se aplican en toda la plataforma, en el tema claro y en el oscuro.</CardDescription>
            </CardHeader>
            <CardContent>
              {/* Se vuelve a montar si cambian los colores guardados (recarga tras un conflicto o cambio de otro administrador). */}
              <SeccionColores key={JSON.stringify(r.datos.colores) + r.datos.version} configuracion={r.datos} />
            </CardContent>
          </Card>
        </div>
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
    </>
  )
}
