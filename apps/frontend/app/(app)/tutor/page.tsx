import type { Metadata } from "next"
import Link from "next/link"
import { BookOpen } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/page-header"
import { BandaSiguiente } from "@/components/siguiente/banda-siguiente"
import { siguienteTutor } from "@/components/siguiente/logica"
import { TutorEstudiantes } from "@/components/seguimiento/tutor-estudiantes"
import { indiceGruposDeTutor } from "@/lib/grupos/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { NIVELES_FILTRO_RIESGO, idValido, listarSeguimientoTutor, type NivelFiltroRiesgo } from "@/lib/seguimiento/api"

export const metadata: Metadata = { title: "Mis estudiantes" }

type Consulta = { cursoId?: string; asignaturaId?: string; incluirRetiradas?: string; riesgo?: string }
const nivelONada = (v: unknown): NivelFiltroRiesgo | "" => NIVELES_FILTRO_RIESGO.find((n) => n === v) ?? ""
const idONada = (v: unknown) => (idValido(v) ? v : "")

/**
 * Estudiantes de los cursos y asignaturas que alcanza el tutor (D-085); no hay un tutor personal por estudiante (D-087).
 * En modo demostración (sin backend), /dashboard, /estudiantes y /tutor muestran la pantalla provisional (se documentará en Frontend.md).
 */
export default async function TutorPage({ searchParams }: { searchParams: Promise<Consulta> }) {
  const contexto = await prepararPagina("/tutor")
  if (!contexto) return <Provisional ruta="/tutor" />
  const q = await searchParams
  const cursoId = idONada(q.cursoId)
  const asignaturaId = idONada(q.asignaturaId)
  const incluirRetiradas = q.incluirRetiradas === "true"
  const riesgo = nivelONada(q.riesgo)
  const [lista, indice] = await Promise.all([listarSeguimientoTutor({ cursoId, asignaturaId, incluirRetiradas, riesgo }), indiceGruposDeTutor()])
  const opciones = { cursos: indice.ok ? (indice.datos.cursos ?? []).map((c) => ({ id: c.id, nombre: c.nombre, asignaturas: (c.asignaturas ?? []).map((a) => ({ id: a.id, nombre: a.nombre })) })) : [] }
  return (
    <>
      <PageHeader
        title="Mis estudiantes"
        description="Estudiantes matriculados en los cursos y asignaturas que tienes asignados: bitácora de contactos y compromisos."
        actions={
          <Button variant="outline" className="min-h-11" render={<Link href="/tutor/cursos" />}>
            <BookOpen data-icon="inline-start" />
            Ver mis cursos
          </Button>
        }
      />
      {lista.ok && <BandaSiguiente datos={siguienteTutor(lista.datos)} />}
      {!indice.ok && <ErrorCarga mensaje={indice.mensaje} />}
      {lista.ok ? <TutorEstudiantes filas={lista.datos} opciones={opciones} cursoId={cursoId} asignaturaId={asignaturaId} incluirRetiradas={incluirRetiradas} riesgo={riesgo} /> : <ErrorCarga mensaje={lista.mensaje} />}
    </>
  )
}
