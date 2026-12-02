import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { rangoFechasCurso, type AsignaturaApi, type MiCursoApi } from "@/lib/cursos/tipos"

/** Estructura del curso del estudiante con matrícula vigente (§9, D-082): módulos y asignaturas, solo lectura. */
export function MiCursoEstructura({ cursos, className }: { cursos: MiCursoApi[]; className?: string }) {
  return (
    <>
      {cursos.map((c) => {
        const vacio = c.modulos.length === 0 && c.asignaturasDirectas.length === 0
        return (
          <Card key={c.id} className={className}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <span className="break-words">{c.nombre}</span>
                <EstadoCursoBadge estado={c.estado} etiqueta={c.estadoEtiqueta} />
              </CardTitle>
              <CardDescription className="tabular-nums">
                {c.programa.nombre} · {rangoFechasCurso(c.fechaInicio, c.fechaFin)}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {c.descripcion && <p className="text-sm break-words">{c.descripcion}</p>}
              {vacio && <p className="text-sm text-muted-foreground">La estructura del curso todavía no está publicada: aún no tiene módulos ni asignaturas.</p>}
              {c.modulos.length > 0 && (
                <ul className="flex flex-col gap-4">
                  {c.modulos.map((m) => (
                    <li key={m.id} className="flex flex-col gap-2">
                      <h3 className="text-sm font-semibold break-words">{m.nombre}</h3>
                      {m.descripcion && <p className="text-xs break-words text-muted-foreground">{m.descripcion}</p>}
                      {m.asignaturas.length === 0 ? <p className="text-xs text-muted-foreground">Sin asignaturas por ahora.</p> : <Asignaturas asignaturas={m.asignaturas} />}
                    </li>
                  ))}
                </ul>
              )}
              {c.asignaturasDirectas.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">{c.modulos.length > 0 ? "Otras asignaturas del curso" : "Asignaturas"}</h3>
                  <Asignaturas asignaturas={c.asignaturasDirectas} />
                </div>
              )}
            </CardContent>
          </Card>
        )
      })}
    </>
  )
}

function Asignaturas({ asignaturas }: { asignaturas: AsignaturaApi[] }) {
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {asignaturas.map((a) => (
        <li key={a.id} className="flex flex-col gap-0.5 p-3">
          <span className="text-sm font-medium break-words">{a.nombre}</span>
          {a.descripcion && <span className="text-xs break-words text-muted-foreground">{a.descripcion}</span>}
        </li>
      ))}
    </ul>
  )
}
