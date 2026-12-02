import { ClipboardList } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ListaResumenes } from "@/components/actividades/tutor-actividades"
import type { ActividadesDeCursoApi } from "@/lib/actividades/tipos"

/** Actividades del curso para el administrador y el coordinador: solo consulta, sin ningún botón de escritura (D-133). */
export function ActividadesCurso({ datos }: { datos: ActividadesDeCursoApi }) {
  const total = datos.asignaturas.reduce((n, a) => n + a.actividades.length, 0)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ClipboardList className="size-4 shrink-0" aria-hidden />
          <h2>Actividades</h2>
        </CardTitle>
        <CardDescription>Solo consulta: las actividades las crean y gestionan los tutores de cada asignatura.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {total === 0 ? (
          <p className="text-sm text-muted-foreground">Este curso todavía no tiene actividades.</p>
        ) : (
          datos.asignaturas
            .filter((a) => a.actividades.length > 0)
            .map((a) => (
              <section key={a.id} aria-label={`Actividades de ${a.nombre}`} className="flex flex-col gap-2">
                <h3 className="text-sm font-medium break-words">
                  {a.nombre} ({a.actividades.length})
                </h3>
                <ListaResumenes actividades={a.actividades} base={`/cursos/${encodeURIComponent(datos.curso.id)}/actividades`} />
              </section>
            ))
        )}
      </CardContent>
    </Card>
  )
}
