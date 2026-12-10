import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight, GraduationCap, Info } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { PageHeader } from "@/components/page-header"
import { BandaSiguiente } from "@/components/siguiente/banda-siguiente"
import { siguienteEstudiante } from "@/components/siguiente/logica"
import { MiMatricula } from "@/components/matriculas/mi-matricula"
import { MiCursoEstructura } from "@/components/cursos/mi-curso-estructura"
import { MiSeguimiento } from "@/components/seguimiento/mi-seguimiento"
import { ProximasEntregas } from "@/components/actividades/estudiante-actividades"
import { listarMisActividades } from "@/lib/actividades/api"
import { modoAuth } from "@/lib/auth/constants"
import { requerirSesion } from "@/lib/auth/session"
import { listarMisCursos } from "@/lib/cursos/api"
import { listarMisGrupos } from "@/lib/grupos/api"
import { listarMisMatriculas } from "@/lib/matriculas/api"
import { estudianteDeEjemplo, primerNombre } from "@/lib/mi-curso"
import { cursos, getConvocatoria, getPrograma } from "@/lib/mock-data"
import { listarMiSeguimiento } from "@/lib/seguimiento/api"
import { ErrorCarga } from "@/lib/institucional/pagina"
import { formatDate } from "@/lib/format"

export const metadata: Metadata = { title: "Mi curso" }

export default async function MiCursoPage() {
  const { cuenta } = await requerirSesion()
  // Con el backend no se leen datos de ejemplo: solo en modo demostración (§8).
  const me = estudianteDeEjemplo(modoAuth(), cuenta.id)
  // Con el backend, la matrícula es real (§8). Lo demás de esta página sigue con datos de ejemplo.
  const reales = modoAuth() === "backend" ? await listarMisMatriculas() : null
  const matriculas = reales?.ok ? reales.datos.matriculas : []

  if (reales && !reales.ok) {
    return <ErrorCarga mensaje={reales.mensaje} />
  }
  // La estructura (módulos y asignaturas) también es real (§9). Si falla, se avisa sin tirar el resto de la página.
  const [estructura, grupos, actividades, seguimiento] = modoAuth() === "backend" ? await Promise.all([listarMisCursos(), listarMisGrupos(), listarMisActividades(), listarMiSeguimiento()]) : [null, null, null, null]
  const misCursos = estructura?.ok ? estructura.datos.cursos : []
  const errorEstructura = estructura && !estructura.ok ? estructura.mensaje : null
  // Grupos de estudiantes (§9.4): si fallan, el resto de la página sigue y se avisa.
  const gruposPorCurso = new Map((grupos?.ok ? grupos.datos.cursos : []).map((c) => [c.id, c]))
  const errorGrupos = grupos && !grupos.ok ? grupos.mensaje : null
  // Actividades reales (§10): alimentan «Próximas entregas». Si fallan, el resto de la página sigue y se avisa.
  const errorActividades = actividades && !actividades.ok ? actividades.mensaje : null
  // Seguimiento (§13.1): compromisos, contactos, progreso y riesgo propios (D-392). Si falla, el resto de la página sigue y se avisa.
  const errorSeguimiento = seguimiento && !seguimiento.ok ? seguimiento.mensaje : null

  if (!me && matriculas.length === 0) {
    return (
      <>
        <PageHeader title={`Hola, ${primerNombre(cuenta.nombre)}`} description="Este es el estado de tu matrícula." />
        <Empty className="esmerilado border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <GraduationCap />
            </EmptyMedia>
            <EmptyTitle>Aún no tienes una matrícula</EmptyTitle>
            <EmptyDescription>Cuando tu admisión se complete, aquí verás tu curso, tu avance y tus entregas.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </>
    )
  }

  if (!me) {
    return (
      <>
        <PageHeader title={`Hola, ${primerNombre(cuenta.nombre)}`} description="Este es el estado de tu matrícula." />
        {actividades?.ok && <BandaSiguiente datos={siguienteEstudiante(actividades.datos.cursos, new Date())} />}
        <div className="grid gap-4 lg:grid-cols-3">
          <MiMatricula matriculas={matriculas} className="lg:col-span-2" />
        </div>
        {errorEstructura && <ErrorCarga mensaje={errorEstructura} />}
        {errorGrupos && <ErrorCarga mensaje={errorGrupos} />}
        {errorActividades && <ErrorCarga mensaje={errorActividades} />}
        {errorSeguimiento && <ErrorCarga mensaje={errorSeguimiento} />}
        <div className="grid gap-4 lg:grid-cols-3">
          <MiCursoEstructura cursos={misCursos} gruposPorCurso={gruposPorCurso} className="lg:col-span-2" />
        </div>
        {actividades?.ok && (
          <div className="grid gap-4 lg:grid-cols-3">
            <ProximasEntregas cursos={actividades.datos.cursos} ahora={new Date()} className="lg:col-span-2" />
          </div>
        )}
        {seguimiento?.ok && <MiSeguimiento cursos={seguimiento.datos} />}
      </>
    )
  }

  const programa = getPrograma(me.programaId)
  const convocatoria = getConvocatoria(me.convocatoriaId)
  const susCursos = cursos.filter((c) => c.convocatoriaId === me.convocatoriaId)

  return (
    <>
      <PageHeader
        title={`Hola, ${primerNombre(me.nombre)}`}
        description="Este es el estado de tu matrícula y de tu curso preparatorio."
        actions={
          <Button render={<Link href="/estudiante/actividades" />}>
            Ir a mis actividades
            <ArrowRight data-icon="inline-end" />
          </Button>
        }
      />

      {modoAuth() === "demo" && <AvisoEjemplo />}
      {actividades?.ok && <BandaSiguiente datos={siguienteEstudiante(actividades.datos.cursos, new Date())} />}

      {errorEstructura && <ErrorCarga mensaje={errorEstructura} />}
      {errorGrupos && <ErrorCarga mensaje={errorGrupos} />}
      {errorSeguimiento && <ErrorCarga mensaje={errorSeguimiento} />}
      {misCursos.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <MiCursoEstructura cursos={misCursos} gruposPorCurso={gruposPorCurso} className="lg:col-span-2" />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {matriculas.length > 0 ? (
          <div className="flex flex-col gap-4 lg:col-span-2">
            <MiMatricula matriculas={matriculas} />
          </div>
        ) : (
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Mi matrícula</CardTitle>
            <CardDescription>
              {programa?.nombre} · {convocatoria?.nombre}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">Programa</dt>
                <dd className="text-sm font-medium">{programa?.nombre}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">Convocatoria</dt>
                <dd className="text-sm font-medium">
                  {convocatoria?.nombre} · {convocatoria && `${formatDate(convocatoria.inicio)} al ${formatDate(convocatoria.fin)}`}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 sm:col-span-2">
                <dt className="text-xs text-muted-foreground">Cursos</dt>
                <dd className="text-sm font-medium">{susCursos.map((c) => c.nombre).join(" · ")}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
        )}

      </div>

      {/* Con el backend, «Próximas entregas» es real (§10); sin él no hay datos de ejemplo de entregas. */}
      {modoAuth() === "backend" && (
        <div className="grid gap-4 lg:grid-cols-3">
          {actividades?.ok ? (
            <ProximasEntregas cursos={actividades.datos.cursos} ahora={new Date()} className="lg:col-span-2" />
          ) : errorActividades ? (
            <div className="lg:col-span-2"><ErrorCarga mensaje={errorActividades} /></div>
          ) : null}
        </div>
      )}
      {seguimiento?.ok && <MiSeguimiento cursos={seguimiento.datos} />}
    </>
  )
}

/** Sin el backend, la matrícula de esta página es de ejemplo; con el backend, la matrícula, la estructura y los tutores son reales (D-087, D-088). */
function AvisoEjemplo() {
  return (
    <Alert>
      <Info />
      <AlertTitle>Datos de ejemplo</AlertTitle>
      <AlertDescription>La matrícula que ves en esta página es de ejemplo: todavía no viene del sistema.</AlertDescription>
    </Alert>
  )
}
