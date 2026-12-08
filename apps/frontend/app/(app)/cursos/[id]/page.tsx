import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CursoDetalle } from "@/components/cursos/curso-detalle"
import { TutoresCurso } from "@/components/cursos/tutores-curso"
import { GruposCurso } from "@/components/grupos/grupos-curso"
import { ActividadesCurso } from "@/components/actividades/actividades-curso"
import { EnlaceEvaluacionesCurso } from "@/components/evaluaciones/evaluaciones-curso"
import { actividadesDeCurso } from "@/lib/actividades/api"
import { listarTutoresDeCurso, verCurso, type CandidatoTutorApi } from "@/lib/cursos/api"
import { gruposDeCurso } from "@/lib/grupos/api"
import { listarUsuarios } from "@/lib/usuarios/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Curso" }

export default async function CursoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const ruta = `/cursos/${encodeURIComponent(id)}`
  const contexto = await prepararPagina(ruta)
  if (!contexto) return <Provisional ruta="/cursos" />
  const esAdmin = contexto.sesion.rolActivo === "admin"
  // Los candidatos a tutor solo se piden con el rol activo de administrador: es quien asigna (D-084).
  const [r, tutores, grupos, actividades, usuarios] = await Promise.all([verCurso(id), listarTutoresDeCurso(id), gruposDeCurso(id), actividadesDeCurso(id), esAdmin ? listarUsuarios({ rol: "tutor", estado: "activo", tamano: 100 }) : null])
  if (!r.ok && r.estado === 404) notFound()
  const candidatos: CandidatoTutorApi[] | null = !esAdmin
    ? null
    : usuarios?.ok
      ? usuarios.datos.usuarios.map((u) => ({ id: u.id, nombre: `${u.nombres} ${u.apellidos}`.trim(), correo: u.correo }))
      : []
  const curso = r.ok ? r.datos.curso : null
  return (
    <>
      <Button variant="ghost" size="sm" className="self-start" render={<Link href="/cursos" />}>
        <ArrowLeft data-icon="inline-start" />
        Volver a los cursos
      </Button>
      {curso ? <CursoDetalle curso={curso} verPlan={esAdmin} /> : !r.ok && <ErrorCarga mensaje={r.mensaje} />}
      {curso &&
        (tutores.ok ? (
          <TutoresCurso
            cursoId={curso.id}
            estadoCurso={curso.estado}
            asignaturas={[...curso.modulos.flatMap((m) => m.asignaturas), ...curso.asignaturasDirectas].map((a) => ({ id: a.id, nombre: a.nombre }))}
            tutores={tutores.datos.tutores}
            candidatos={candidatos}
            candidatosTruncados={Boolean(usuarios?.ok && usuarios.datos.total > usuarios.datos.usuarios.length)}
            errorCandidatos={esAdmin && usuarios && !usuarios.ok ? usuarios.mensaje : null}
          />
        ) : (
          <ErrorCarga mensaje={tutores.mensaje} />
        ))}
      {curso && (grupos.ok ? <GruposCurso datos={grupos.datos} /> : <ErrorCarga mensaje={grupos.mensaje} />)}
      {curso && (actividades.ok ? <ActividadesCurso datos={actividades.datos} /> : <ErrorCarga mensaje={actividades.mensaje} />)}
      {curso && <EnlaceEvaluacionesCurso cursoId={curso.id} />}
    </>
  )
}
