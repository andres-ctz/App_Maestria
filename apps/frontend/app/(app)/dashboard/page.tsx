import type { Metadata } from "next"
import Link from "next/link"
import { FileText, FileClock, Handshake, Inbox, Info, ShieldAlert, Users } from "lucide-react"
import { AvisoConfiguracionInicial } from "@/components/institucion/aviso-configuracion-inicial"
import { PageHeader } from "@/components/page-header"
import { BandaSiguiente } from "@/components/siguiente/banda-siguiente"
import { siguienteGestion } from "@/components/siguiente/logica"
import { StatCard } from "@/components/stat-card"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { resumenSeguimientoGestion } from "@/lib/seguimiento/api"
import { ETIQUETA_NIVEL_RIESGO } from "@/lib/seguimiento/tipos"

export const metadata: Metadata = { title: "Panel ejecutivo" }

/**
 * Panel de gestión (§13.2): solo conteos reales de GET /gestion/seguimiento/resumen (administración todo; coordinación, sus
 * programas). Con recuentos de riesgo por nivel (D-421); sin retención ni vencimientos de ejemplo: los indicadores institucionales siguen pendientes (§23).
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
        description={`Conteos reales de lo que hay hoy ${alcance}. Los indicadores institucionales están pendientes de definición.`}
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
          <BandaSiguiente datos={siguienteGestion(r.datos)} />
          <section aria-label="Indicadores clave" className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Matrículas vigentes" value={String(r.datos.matriculasVigentes)} hint={`en cursos ${alcance}`} icon={Users} />
            <StatCard label="Postulaciones en proceso" value={String(r.datos.postulacionesEnProceso)} hint="requieren una acción de admisión" icon={FileClock} />
            <StatCard label="Entregas por revisar" value={String(r.datos.entregasPorRevisar)} hint="sin calificar o con un intento nuevo" icon={Inbox} />
            <StatCard label="Compromisos vencidos" value={String(r.datos.compromisosVencidos)} hint="de la bitácora de tutoría" icon={Handshake} />
          </section>
          {r.datos.riesgo && (
            <section aria-labelledby="riesgo-panel" className="flex min-w-0 flex-col gap-3">
              <h2 id="riesgo-panel" className="flex items-center gap-2 text-base font-medium">
                <ShieldAlert className="size-4 text-muted-foreground" aria-hidden />
                Riesgo académico de las matrículas vigentes
              </h2>
              <div className="grid min-w-0 grid-cols-1 gap-4 min-[420px]:grid-cols-2 xl:grid-cols-4">
                <StatCard label={`Riesgo ${ETIQUETA_NIVEL_RIESGO.alto.toLowerCase()}`} value={String(r.datos.riesgo.alto)} hint="matrículas; en alguna asignatura ya no alcanza la nota mínima" icon={ShieldAlert} />
                <StatCard label={`Riesgo ${ETIQUETA_NIVEL_RIESGO.medio.toLowerCase()}`} value={String(r.datos.riesgo.medio)} hint="matrículas; aún pueden aprobar, con rendimiento bajo el mínimo" icon={ShieldAlert} />
                <StatCard label={`Riesgo ${ETIQUETA_NIVEL_RIESGO.bajo.toLowerCase()}`} value={String(r.datos.riesgo.bajo)} hint="matrículas con rendimiento al nivel del mínimo" icon={ShieldAlert} />
                <StatCard label={ETIQUETA_NIVEL_RIESGO["sin-calcular"]} value={String(r.datos.riesgo.sinCalcular)} hint="matrículas sin base suficiente (plan incompleto o sin evaluación)" icon={Info} />
              </div>
              <Button variant="outline" className="min-h-11 self-start" render={<Link href="/estudiantes?riesgo=alto" />}>
                Ver estudiantes en riesgo alto
              </Button>
            </section>
          )}
          {r.datos.calculadoEn && <p className="text-xs text-muted-foreground">Calculado el {r.datos.calculadoEn.texto}.</p>}
        </>
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
      <section aria-label="Pendientes de definición" className="grid min-w-0 grid-cols-1 gap-4">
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
      </section>
    </>
  )
}
