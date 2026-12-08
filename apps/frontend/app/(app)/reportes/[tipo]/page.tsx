import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { AlertTriangle, ChevronLeft } from "lucide-react"
import { PageHeader } from "@/components/page-header"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ExportarReporte } from "@/components/reportes/exportar-reporte"
import { AvisosPendientes, FormularioReporte, ResultadoReporte, type OpcionesFiltros } from "@/components/reportes/reportes-vista"
import { listarConvocatorias } from "@/lib/convocatorias/api"
import { listarCursos, listarCursosDeTutor } from "@/lib/cursos/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { listarFacultades, listarPeriodos, listarProgramas } from "@/lib/institucional/api"
import { catalogoReportes, consultarReporte, filtrosDeConsulta, paginaDeConsulta } from "@/lib/reportes/api"
import { TITULOS_REPORTE } from "@/lib/reportes/tipos"

export async function generateMetadata({ params }: { params: Promise<{ tipo: string }> }): Promise<Metadata> {
  const { tipo } = await params
  return { title: TITULOS_REPORTE[tipo] ?? "Reporte" }
}

type Consulta = Record<string, string | string[] | undefined>

const unicos = (items: { valor: string; etiqueta: string }[]) => [...new Map(items.map((i) => [i.valor, i])).values()]

/** Listas para los filtros: las mismas que ya limitan por rol. Sin lista, el formulario pide el identificador. */
async function opcionesDeFiltros(esTutor: boolean): Promise<OpcionesFiltros> {
  if (esTutor) {
    const cursos = await listarCursosDeTutor()
    if (!cursos.ok) return {}
    const c = cursos.datos.cursos
    return {
      curso: unicos(c.map((x) => ({ valor: x.id, etiqueta: x.nombre }))),
      programa: unicos(c.map((x) => ({ valor: x.programa.id, etiqueta: `${x.programa.codigo} · ${x.programa.nombre}` }))),
      convocatoria: unicos(c.map((x) => ({ valor: x.convocatoria.id, etiqueta: x.convocatoria.nombre }))),
      periodo: unicos(c.map((x) => ({ valor: x.periodo.id, etiqueta: `${x.periodo.codigo} · ${x.periodo.nombre}` }))),
    }
  }
  const [programas, facultades, periodos, convocatorias, cursos] = await Promise.all([listarProgramas(), listarFacultades(), listarPeriodos(), listarConvocatorias(), listarCursos()])
  return {
    ...(programas.ok && { programa: programas.datos.map((p) => ({ valor: p.id, etiqueta: `${p.codigo} · ${p.nombre}` })) }),
    ...(facultades.ok && { facultad: facultades.datos.map((f) => ({ valor: f.id, etiqueta: `${f.codigo} · ${f.nombre}` })) }),
    ...(periodos.ok && { periodo: periodos.datos.map((p) => ({ valor: p.id, etiqueta: `${p.codigo} · ${p.nombre}` })) }),
    ...(convocatorias.ok && { convocatoria: convocatorias.datos.map((c) => ({ valor: c.id, etiqueta: `${c.programa.codigo} · ${c.nombre}` })) }),
    ...(cursos.ok && { curso: cursos.datos.cursos.map((c) => ({ valor: c.id, etiqueta: c.nombre })) }),
  }
}

/** Un reporte (§17.1, §17.2): filtros por GET, tabla paginada y avisos de lo pendiente. El backend limita el alcance. */
export default async function ReportePage({ params, searchParams }: { params: Promise<{ tipo: string }>; searchParams: Promise<Consulta> }) {
  const { tipo } = await params
  const contexto = await prepararPagina(`/reportes/${tipo}`)
  if (!contexto) return <Provisional ruta={`/reportes/${tipo}`} />
  const esTutor = contexto.sesion.rolActivo === "tutor"

  const catalogo = await catalogoReportes(esTutor)
  if (!catalogo.ok) return <ErrorCarga mensaje={catalogo.mensaje} />
  const definicion = catalogo.datos.reportes.find((r) => r.tipo === tipo)
  if (!definicion) notFound()

  const consulta = await searchParams
  const { filtros, errores } = filtrosDeConsulta(consulta, definicion.filtros)
  const hayErrores = Object.keys(errores).length > 0
  const [opciones, resultado] = await Promise.all([
    opcionesDeFiltros(esTutor),
    definicion.disponible && !hayErrores ? consultarReporte(esTutor, tipo, filtros, paginaDeConsulta(consulta.pagina)) : Promise.resolve(null),
  ])

  return (
    <>
      <PageHeader
        title={definicion.titulo}
        description={definicion.descripcion}
        actions={
          <>
            {definicion.exportable && definicion.disponible && !hayErrores && resultado?.ok && <ExportarReporte tipo={tipo} titulo={definicion.titulo} filtros={filtros} total={resultado.datos.total} />}
            <Button variant="outline" className="min-h-11" render={<Link href="/reportes" />}>
              <ChevronLeft data-icon="inline-start" />
              Todos los reportes
            </Button>
          </>
        }
      />
      <div className="flex min-w-0 flex-col gap-6">
        <AvisosPendientes pendientes={resultado?.ok ? resultado.datos.pendientes : definicion.pendientes} />
        {!definicion.disponible ? (
          <Alert>
            <AlertTriangle />
            <AlertTitle>Pendiente de definición institucional</AlertTitle>
            <AlertDescription>{definicion.motivoNoDisponible}</AlertDescription>
          </Alert>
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
            <FormularioReporte tipo={tipo} titulo={definicion.titulo} filtrosDef={definicion.filtros} filtros={filtros} errores={errores} opciones={opciones} />
            {resultado &&
              !(resultado.ok && resultado.datos.columnas.length === 0) &&
              (resultado.ok ? (
                <ResultadoReporte tipo={tipo} datos={resultado.datos} filtros={filtros} />
              ) : resultado.estado === 400 ? (
                <Alert variant="destructive" role="alert">
                  <AlertTriangle />
                  <AlertTitle>No se pudo aplicar la consulta</AlertTitle>
                  <AlertDescription>{resultado.mensaje}</AlertDescription>
                </Alert>
              ) : (
                <ErrorCarga mensaje={resultado.mensaje} />
              ))}
          </>
        )}
      </div>
    </>
  )
}
