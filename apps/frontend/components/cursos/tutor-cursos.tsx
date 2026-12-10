import Link from "next/link"
import { Ban, Check, ClipboardList, Info, Inbox, Mail, Users } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { rangoFechasCurso, type AsignaturaTutorApi, type CursoTutorDetalleApi, type CursoTutorResumenApi } from "@/lib/cursos/tipos"

/** Cursos que alcanza el tutor con alguna asignación activa (§9, D-085). */
export function TutorCursosLista({ cursos }: { cursos: CursoTutorResumenApi[] }) {
  if (cursos.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox />
          </EmptyMedia>
          <EmptyTitle>Todavía no tienes cursos asignados</EmptyTitle>
          <EmptyDescription>Cuando el administrador te asigne a un curso o a una asignatura, aparecerá aquí.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {cursos.map((c) => (
        <li key={c.id}>
          <Card className="h-full">
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <h2 className="break-words">
                  <Link href={`/tutor/cursos/${encodeURIComponent(c.id)}`} className="underline-offset-4 hover:underline focus-visible:underline">
                    {c.nombre}
                  </Link>
                </h2>
                <EstadoCursoBadge estado={c.estado} etiqueta={c.estadoEtiqueta} />
              </CardTitle>
              <CardDescription className="break-words">
                {c.programa.nombre} · {c.periodo.nombre}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-1 text-sm">
              <p className="tabular-nums">{rangoFechasCurso(c.fechaInicio, c.fechaFin)}</p>
              <p className="text-muted-foreground">
                {c.alcanceCompleto
                  ? "Curso completo"
                  : `${c.totalAsignaturasAlcanzadas} ${c.totalAsignaturasAlcanzadas === 1 ? "asignatura asignada" : "asignaturas asignadas"}`}
                {" · "}
                {c.totalEstudiantes} {c.totalEstudiantes === 1 ? "estudiante" : "estudiantes"}
              </p>
              {c.soloLectura && <p className="text-xs text-muted-foreground">Solo lectura por el estado del curso.</p>}
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  )
}

/** Detalle del curso del tutor: estructura con sus asignaturas marcadas y estudiantes matriculados (D-086, D-094). */
export function TutorCursoDetalle({ datos }: { datos: CursoTutorDetalleApi }) {
  const { curso, modulos, asignaturasDirectas, estudiantes } = datos
  const vacio = modulos.length === 0 && asignaturasDirectas.length === 0
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="gap-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="text-2xl font-semibold tracking-tight text-balance break-words">{curso.nombre}</h1>
              <p className="text-sm break-words text-muted-foreground">{curso.programa.nombre}</p>
            </div>
            <EstadoCursoBadge estado={curso.estado} etiqueta={curso.estadoEtiqueta} />
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <p className="text-sm tabular-nums">{rangoFechasCurso(curso.fechaInicio, curso.fechaFin)}</p>
          {curso.descripcion && <p className="text-sm break-words">{curso.descripcion}</p>}
          <p className="text-sm text-muted-foreground">{curso.alcanceCompleto ? "Tienes asignado el curso completo." : "Tienes asignadas las asignaturas marcadas."}</p>
        </CardContent>
      </Card>

      {curso.soloLectura && (
        <Alert>
          <Ban />
          <AlertTitle>Solo lectura</AlertTitle>
          <AlertDescription>Con el curso en estado «{curso.estadoEtiqueta}» solo puedes consultar la estructura y los estudiantes.</AlertDescription>
        </Alert>
      )}

      <section aria-labelledby="titulo-estructura-tutor" className="flex flex-col gap-4">
        <h2 id="titulo-estructura-tutor" className="text-lg font-semibold tracking-tight">
          Estructura del curso
        </h2>
        {vacio && <p className="rounded-tarjeta border border-dashed p-4 text-sm text-muted-foreground">Este curso todavía no tiene módulos ni asignaturas.</p>}
        {modulos.length > 0 && (
          <ul className="flex flex-col gap-4">
            {modulos.map((m) => (
              <li key={m.id} className="flex flex-col gap-2 rounded-tarjeta esmerilado p-4">
                <h3 className="font-medium break-words">{m.nombre}</h3>
                {m.descripcion && <p className="text-sm break-words text-muted-foreground">{m.descripcion}</p>}
                {m.asignaturas.length === 0 ? <p className="text-sm text-muted-foreground">Este módulo no tiene asignaturas.</p> : <Asignaturas asignaturas={m.asignaturas} />}
              </li>
            ))}
          </ul>
        )}
        {asignaturasDirectas.length > 0 && (
          <div className="flex flex-col gap-2 rounded-tarjeta esmerilado p-4">
            <h3 className="font-medium">{modulos.length > 0 ? "Otras asignaturas del curso" : "Asignaturas"}</h3>
            <Asignaturas asignaturas={asignaturasDirectas} />
          </div>
        )}
      </section>

      <section aria-labelledby="titulo-estudiantes-tutor" className="flex flex-col gap-3">
        <h2 id="titulo-estudiantes-tutor" className="text-lg font-semibold tracking-tight">
          Estudiantes ({estudiantes.length})
        </h2>
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {curso.estado === "finalizado" ? "Estudiantes con matrícula finalizada." : "Estudiantes con matrícula vigente."} No se reparten estudiantes entre tutores: todos los tutores del curso y de sus asignaturas los atienden.
        </p>
        {estudiantes.length === 0 ? (
          <p className="rounded-tarjeta border border-dashed p-4 text-sm text-muted-foreground">No hay estudiantes en este curso por ahora.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-tarjeta esmerilado">
            {estudiantes.map((e) => (
              <li key={e.matriculaId} className="flex flex-col gap-0.5 p-3">
                <span className="text-sm font-medium break-words">
                  {e.apellidos}, {e.nombres}
                </span>
                <a href={`mailto:${e.correo}`} className="flex w-fit max-w-full items-center gap-1.5 rounded-sm text-xs break-all text-muted-foreground underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                  <Mail className="size-3.5 shrink-0" aria-hidden />
                  {e.correo}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function Asignaturas({ asignaturas }: { asignaturas: AsignaturaTutorApi[] }) {
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {asignaturas.map((a) => (
        <li key={a.id} className="flex items-start gap-2 p-3">
          {a.alcanzada ? <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> : <span className="size-4 shrink-0" aria-hidden />}
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium break-words">
              {a.nombre}
              {a.alcanzada ? <span className="ml-2 text-xs font-normal text-primary">Asignada a ti</span> : <span className="ml-2 text-xs font-normal text-muted-foreground">No asignada</span>}
            </span>
            {a.descripcion && <span className="text-xs break-words text-muted-foreground">{a.descripcion}</span>}
            {a.alcanzada && (
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                <Link href={`/tutor/grupos/${encodeURIComponent(a.id)}`} aria-label={`Grupos de ${a.nombre}`} className="flex w-fit items-center gap-1.5 rounded-sm text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                  <Users className="size-3.5 shrink-0" aria-hidden />
                  Grupos
                </Link>
                <Link href={`/tutor/actividades/${encodeURIComponent(a.id)}`} aria-label={`Actividades de ${a.nombre}`} className="flex w-fit items-center gap-1.5 rounded-sm text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                  <ClipboardList className="size-3.5 shrink-0" aria-hidden />
                  Actividades
                </Link>
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}
