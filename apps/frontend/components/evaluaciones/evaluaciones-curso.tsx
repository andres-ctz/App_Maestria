import Link from "next/link"
import { ListChecks } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ListaEvaluaciones } from "@/components/evaluaciones/comunes"
import type { EvaluacionesDeCursoApi } from "@/lib/evaluaciones/tipos"

/** Evaluaciones del curso para el administrador y el coordinador: solo consulta, sin ningún botón de escritura (D-182, D-204). */
export function EvaluacionesCurso({ datos }: { datos: EvaluacionesDeCursoApi }) {
  const total = datos.asignaturas.reduce((n, a) => n + a.evaluaciones.length, 0)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="size-4 shrink-0" aria-hidden />
          <h2>Evaluaciones</h2>
        </CardTitle>
        <CardDescription>Solo consulta: las evaluaciones y el banco de preguntas los gestionan los tutores de cada asignatura.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {total === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ListChecks />
              </EmptyMedia>
              <EmptyTitle>Este curso todavía no tiene evaluaciones</EmptyTitle>
              <EmptyDescription>Cuando los tutores creen evaluaciones, las verás aquí con sus intentos.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          datos.asignaturas
            .filter((a) => a.evaluaciones.length > 0)
            .map((a) => (
              <section key={a.id} aria-label={`Evaluaciones de ${a.nombre}`} className="flex flex-col gap-2">
                <h3 className="text-sm font-medium break-words">
                  {a.nombre} ({a.evaluaciones.length})
                </h3>
                <ListaEvaluaciones evaluaciones={a.evaluaciones} base={`/cursos/${encodeURIComponent(datos.curso.id)}/evaluaciones`} />
              </section>
            ))
        )}
      </CardContent>
    </Card>
  )
}

/** Acceso desde la página del curso a sus evaluaciones (consulta). */
export function EnlaceEvaluacionesCurso({ cursoId }: { cursoId: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="size-4 shrink-0" aria-hidden />
          <h2>Evaluaciones</h2>
        </CardTitle>
        <CardDescription>Consulta las evaluaciones en línea del curso, su configuración y los intentos de los estudiantes.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" render={<Link href={`/cursos/${encodeURIComponent(cursoId)}/evaluaciones`} />}>
          Ver las evaluaciones del curso
        </Button>
      </CardContent>
    </Card>
  )
}
