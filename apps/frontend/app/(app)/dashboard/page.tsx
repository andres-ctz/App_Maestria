import type { Metadata } from "next"
import Link from "next/link"
import { FileText, FileClock, Handshake, Inbox, Info, Users } from "lucide-react"
import { AvisoConfiguracionInicial } from "@/components/institucion/aviso-configuracion-inicial"
import { PageHeader } from "@/components/page-header"
import { StatCard } from "@/components/stat-card"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { resumenSeguimientoGestion } from "@/lib/seguimiento/api"
import { TEXTO_RIESGO_PENDIENTE } from "@/lib/seguimiento/tipos"

export const metadata: Metadata = { title: "Panel ejecutivo" }

/**
 * Panel de gestión (§13.2): solo conteos reales de GET /gestion/seguimiento/resumen (administración todo; coordinación, sus
 * programas). Sin retención, riesgo ni vencimientos de ejemplo: los indicadores institucionales y el riesgo siguen pendientes (§23).
 * En modo demostración (sin backend), /dashboard, /estudiantes y /tutor muestran la pantalla provisional (se documentará en Frontend.md).
 */
export default async function DashboardPage() {
  const contexto = await prepararPagina("/dashboard")
  if (!contexto) return <Provisional ruta="/dashboard" />
  const r = await resumenSeguimientoGestion()
  // Administración ve todos los programas; coordinación, solo los suyos.
  const alcance = contexto.sesion.rolActivo === "admin" ? "en todos los programas" : "en tus programas"
  return (
    <>
      <PageHeader
        title="Panel ejecutivo"
        description={`Conteos reales de lo que hay hoy ${alcance}. Los indicadores institucionales y el riesgo académico están pendientes de definición.`}
        actions={
          <>
            <Button variant="outline" className="min-h-11" render={<Link href="/reportes" />}>
              <FileText data-icon="inline-start" />
              Reportes
            </Button>
            <Button className="min-h-11" render={<Link href="/estudiantes" />}>
              Estudiantes y seguimiento
            </Button>
          </>
        }
      />
      {contexto.sesion.rolActivo === "admin" && <AvisoConfiguracionInicial />}
      {r.ok ? (
        <>
          <section aria-label="Indicadores clave" className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Matrículas vigentes" value={String(r.datos.matriculasVigentes)} hint={`en cursos ${alcance}`} icon={Users} />
            <StatCard label="Postulaciones en proceso" value={String(r.datos.postulacionesEnProceso)} hint="requieren una acción de admisión" icon={FileClock} />
            <StatCard label="Entregas por revisar" value={String(r.datos.entregasPorRevisar)} hint="sin calificar o con un intento nuevo" icon={Inbox} />
            <StatCard label="Compromisos vencidos" value={String(r.datos.compromisosVencidos)} hint="de la bitácora de tutoría" icon={Handshake} />
          </section>
          {r.datos.calculadoEn && <p className="text-xs text-muted-foreground">Calculado el {r.datos.calculadoEn.texto}.</p>}
        </>
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
      <section aria-label="Pendientes de definición" className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Info className="size-4 text-muted-foreground" aria-hidden />
              <h2>Indicadores institucionales pendientes de definición</h2>
            </CardTitle>
            <CardDescription>Retención, graduación y otros indicadores de gestión.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">Se mostrarán cuando la institución defina qué medir y cómo (Pendientes D). Hasta entonces no hay cifras de ejemplo en este panel.</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Info className="size-4 text-muted-foreground" aria-hidden />
              <h2>Riesgo académico: {TEXTO_RIESGO_PENDIENTE.toLowerCase()}</h2>
            </CardTitle>
            <CardDescription>Sin niveles ni umbrales (§23).</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">Los criterios los define la institución; mientras tanto el seguimiento muestra hechos (vencidas, sin rendir, bajo el mínimo) y no clasifica a nadie.</CardContent>
        </Card>
      </section>
    </>
  )
}
