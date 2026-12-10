import type { Metadata } from "next"
import Link from "next/link"
import { FileText, FileClock, Handshake, Inbox, Info, Users } from "lucide-react"
import { AvisoConfiguracionInicial } from "@/components/institucion/aviso-configuracion-inicial"
import { PageHeader } from "@/components/page-header"
import { BandaSiguiente } from "@/components/siguiente/banda-siguiente"
import { siguienteGestion } from "@/components/siguiente/logica"
import { StatCard } from "@/components/stat-card"
import { Button } from "@/components/ui/button"
import { FranjaRiesgo } from "@/components/dashboard/franja-riesgo"
import { FILAS_RECIENTES, TablaReciente, type VistaReciente } from "@/components/dashboard/tabla-reciente"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { listarConvocatorias } from "@/lib/convocatorias/api"
import { listarPostulaciones } from "@/lib/postulaciones/api"
import { listarSeguimientoGestion, resumenSeguimientoGestion } from "@/lib/seguimiento/api"

export const metadata: Metadata = { title: "Panel ejecutivo" }

/**
 * Panel de gestión (§13.2): solo conteos reales de GET /gestion/seguimiento/resumen (administración todo; coordinación, sus
 * programas). Con recuentos de riesgo por nivel (D-421); sin retención ni vencimientos de ejemplo: los indicadores institucionales siguen pendientes (§23).
 * En modo demostración (sin backend), /dashboard, /estudiantes y /tutor muestran la pantalla provisional (se documentará en Frontend.md).
 */
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ vista?: string }> }) {
  const contexto = await prepararPagina("/dashboard")
  if (!contexto) return <Provisional ruta="/dashboard" />
  const vista: VistaReciente = (await searchParams).vista === "riesgo" ? "riesgo" : "postulaciones"
  const [r, convocatorias, listaPostulaciones, listaRiesgo] = await Promise.all([
    resumenSeguimientoGestion(),
    listarConvocatorias(),
    vista === "postulaciones" ? listarPostulaciones() : null,
    vista === "riesgo" ? listarSeguimientoGestion({ riesgo: "alto", tamano: FILAS_RECIENTES }) : null,
  ])
  // Cierre de postulaciones de las convocatorias abiertas (solo lectura) para el plazo de la banda.
  const cierres = convocatorias.ok ? convocatorias.datos.filter((c) => c.estado === "abierta").map((c) => c.cierrePostulaciones) : []
  const postulaciones = listaPostulaciones?.ok
    ? listaPostulaciones.datos
        .filter((p) => p.enviadaEn)
        .sort((a, b) => (b.enviadaEn ?? "").localeCompare(a.enviadaEn ?? ""))
        .slice(0, FILAS_RECIENTES)
    : null
  const enRiesgo = listaRiesgo?.ok ? listaRiesgo.datos.filas.slice(0, FILAS_RECIENTES) : null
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
          <BandaSiguiente datos={siguienteGestion(r.datos, cierres)} />
          <section aria-label="Indicadores clave" className="grid min-w-0 grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard label="Matrículas vigentes" value={String(r.datos.matriculasVigentes)} hint={`en cursos ${alcance}`} icon={Users} />
            <StatCard label="Postulaciones en proceso" value={String(r.datos.postulacionesEnProceso)} hint="requieren una acción de admisión" icon={FileClock} />
            <StatCard label="Entregas por revisar" value={String(r.datos.entregasPorRevisar)} hint="sin calificar o con un intento nuevo" icon={Inbox} />
            <StatCard label="Compromisos vencidos" value={String(r.datos.compromisosVencidos)} hint="de la bitácora de tutoría" icon={Handshake} />
          </section>
          {r.datos.riesgo && <FranjaRiesgo riesgo={r.datos.riesgo} />}
          <TablaReciente vista={vista} postulaciones={postulaciones} riesgo={enRiesgo} />
          {r.datos.calculadoEn && <p className="text-xs text-muted-foreground">Calculado el {r.datos.calculadoEn.texto}.</p>}
        </>
      ) : (
        <ErrorCarga mensaje={r.mensaje} />
      )}
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>Indicadores institucionales pendientes de definición (retención, graduación y otros): no hay cifras de ejemplo en este panel (Pendientes D).</span>
      </p>
    </>
  )
}
