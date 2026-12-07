import type { Metadata } from "next"
import Link from "next/link"
import { Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/page-header"
import { EstudiantesTable } from "@/components/estudiantes/estudiantes-table"
import { listarConvocatorias } from "@/lib/convocatorias/api"
import { listarCursos } from "@/lib/cursos/api"
import { listarProgramas } from "@/lib/institucional/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { hrefReporte } from "@/lib/reportes/tipos"
import { NIVELES_FILTRO_RIESGO, idValido, listarSeguimientoGestion, paginaDeConsulta, type NivelFiltroRiesgo } from "@/lib/seguimiento/api"

export const metadata: Metadata = { title: "Estudiantes y seguimiento" }

type Consulta = { programaId?: string; convocatoriaId?: string; cursoId?: string; incluirRetiradas?: string; riesgo?: string; q?: string; pagina?: string }
const idONada = (v: unknown) => (idValido(v) ? v : "")
const nivelONada = (v: unknown): NivelFiltroRiesgo | "" => NIVELES_FILTRO_RIESGO.find((n) => n === v) ?? ""

/**
 * Seguimiento en gestión: solo lectura (D-278). El nivel de riesgo (D-415) se filtra en el servidor.
 * Lista paginada (D-306). En modo demostración (sin backend), /dashboard, /estudiantes y /tutor muestran la pantalla
 * provisional (se documentará en Frontend.md).
 */
export default async function EstudiantesPage({ searchParams }: { searchParams: Promise<Consulta> }) {
  const contexto = await prepararPagina("/estudiantes")
  if (!contexto) return <Provisional ruta="/estudiantes" />
  const q = await searchParams
  const filtros = { programaId: idONada(q.programaId), convocatoriaId: idONada(q.convocatoriaId), cursoId: idONada(q.cursoId), incluirRetiradas: q.incluirRetiradas === "true", riesgo: nivelONada(q.riesgo) }
  const pagina = paginaDeConsulta(q.pagina)
  const [lista, programas, convocatorias, cursos] = await Promise.all([listarSeguimientoGestion({ ...filtros, pagina }), listarProgramas(), listarConvocatorias(), listarCursos()])
  const opciones = {
    programas: programas.ok ? (programas.datos ?? []).map((p) => ({ id: p.id, nombre: p.nombre })) : [],
    convocatorias: convocatorias.ok ? (convocatorias.datos ?? []).map((c) => ({ id: c.id, nombre: c.nombre, programaId: c.programa?.id ?? "" })) : [],
    cursos: cursos.ok ? (cursos.datos.cursos ?? []).map((c) => ({ id: c.id, nombre: c.nombre, convocatoriaId: c.convocatoria?.id ?? "" })) : [],
  }
  return (
    <>
      <PageHeader title="Estudiantes y seguimiento" description="Consulta la bitácora y los compromisos de los estudiantes matriculados. Los tutores escriben el seguimiento; aquí es de solo lectura. La admisión de postulantes se gestiona en Postulaciones."
        actions={
          <>
            <Button variant="outline" className="min-h-11" render={<Link href={hrefReporte("riesgos", { programaId: filtros.programaId, cursoId: filtros.cursoId, estado: filtros.riesgo, incluirRetiradas: filtros.incluirRetiradas ? "true" : "" })} />}>
              <Download data-icon="inline-start" />
              Reporte de riesgos
            </Button>
            <Button variant="outline" render={<Link href={hrefReporte("estudiantes", { programaId: filtros.programaId, convocatoriaId: filtros.convocatoriaId, cursoId: filtros.cursoId, incluirRetiradas: filtros.incluirRetiradas ? "true" : "" })} />}>
              <Download data-icon="inline-start" />
              Ver reporte
            </Button>
          </>
        }
      />
      {lista.ok ? <EstudiantesTable filas={lista.datos.filas} opciones={opciones} filtros={filtros} initialQuery={q.q ?? ""} pagina={{ numero: lista.datos.pagina, total: lista.datos.total, tamano: lista.datos.tamano }} /> : <ErrorCarga mensaje={lista.mensaje} />}
    </>
  )
}
