import { Info, Mail } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { MisGrupos } from "@/components/grupos/mis-grupos"
import type { MisGruposApi } from "@/lib/grupos/tipos"
import { nombreCompleto, rangoFechasCurso, type AsignaturaMiCursoApi, type MiCursoApi, type TutorPublicoApi } from "@/lib/cursos/tipos"

/** Estructura del curso del estudiante con matrícula Vigente o Finalizada (§9, D-082, D-126): módulos y asignaturas, solo lectura. */
export function MiCursoEstructura({ cursos, gruposPorCurso, className }: { cursos: MiCursoApi[]; gruposPorCurso?: Map<string, MisGruposApi["cursos"][number]>; className?: string }) {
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
              {c.soloLectura && (
                <Alert>
                  <Info />
                  <AlertDescription>Con el curso en estado «{c.estadoEtiqueta}» lo ves en solo consulta: estructura, tutores y grupos.</AlertDescription>
                </Alert>
              )}
              {c.descripcion && <p className="text-sm break-words">{c.descripcion}</p>}
              {c.tutoresCurso.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">{c.tutoresCurso.length === 1 ? "Tutor del curso" : "Tutores del curso"}</h3>
                  <Tutores tutores={c.tutoresCurso} />
                </div>
              )}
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
              {gruposPorCurso?.get(c.id) && <MisGrupos curso={gruposPorCurso.get(c.id)!} />}
            </CardContent>
          </Card>
        )
      })}
    </>
  )
}

function Asignaturas({ asignaturas }: { asignaturas: AsignaturaMiCursoApi[] }) {
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {asignaturas.map((a) => (
        <li key={a.id} className="flex flex-col gap-0.5 p-3">
          <span className="text-sm font-medium break-words">{a.nombre}</span>
          {a.descripcion && <span className="text-xs break-words text-muted-foreground">{a.descripcion}</span>}
          {a.tutores.length > 0 && (
            <div className="mt-1 flex flex-col gap-1">
              <span className="text-xs font-medium">{a.tutores.length === 1 ? "Tutor de la asignatura" : "Tutores de la asignatura"}</span>
              <Tutores tutores={a.tutores} />
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Nombre y correo institucional con enlace para escribirle (D-088, D-096). */
function Tutores({ tutores }: { tutores: TutorPublicoApi[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {tutores.map((t) => (
        <li key={t.correo} className="flex flex-col text-sm">
          <span className="font-medium break-words">{nombreCompleto(t)}</span>
          <a href={`mailto:${t.correo}`} className="flex w-fit max-w-full items-center gap-1.5 rounded-sm text-xs break-all text-muted-foreground underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            <Mail className="size-3.5 shrink-0" aria-hidden />
            {t.correo}
          </a>
        </li>
      ))}
    </ul>
  )
}
