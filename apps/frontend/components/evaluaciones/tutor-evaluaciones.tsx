"use client"

import Link from "next/link"
import { Ban, Inbox, LibraryBig, ListChecks, Plus } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { useDialogos } from "@/components/actividades/comunes"
import { ListaEvaluaciones, claseEnlace } from "@/components/evaluaciones/comunes"
import { DialogoEvaluacion } from "@/components/evaluaciones/formulario-evaluacion"
import type { EvaluacionesDeAsignaturaApi, IndiceEvaluacionesApi } from "@/lib/evaluaciones/tipos"

/** Asignaturas que alcanza el tutor, por curso (D-182). */
export function TutorEvaluacionesIndice({ cursos }: { cursos: IndiceEvaluacionesApi["cursos"] }) {
  const conAsignaturas = cursos.filter((c) => c.asignaturas.length > 0)
  if (conAsignaturas.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox />
          </EmptyMedia>
          <EmptyTitle>Todavía no tienes asignaturas</EmptyTitle>
          <EmptyDescription>Cuando el administrador te asigne a un curso o a una asignatura, podrás armar su banco de preguntas y crear sus evaluaciones aquí.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {conAsignaturas.map((c) => (
        <Card key={c.id}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <h2 className="break-words">{c.nombre}</h2>
              <EstadoCursoBadge estado={c.estado} etiqueta={c.estadoEtiqueta} />
            </CardTitle>
            {c.soloLectura && <CardDescription>Solo lectura por el estado del curso.</CardDescription>}
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y rounded-lg border">
              {c.asignaturas.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="flex min-w-0 flex-col">
                    <Link href={`/tutor/evaluaciones/${encodeURIComponent(a.id)}`} className={`${claseEnlace} text-sm font-medium break-words`}>
                      {a.nombre}
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      {a.totalEvaluaciones === 0 ? "Sin evaluaciones" : `${a.totalEvaluaciones} ${a.totalEvaluaciones === 1 ? "evaluación" : "evaluaciones"} · ${a.totalPublicadas} ${a.totalPublicadas === 1 ? "publicada" : "publicadas"}`}
                      {" · "}
                      {a.totalPreguntasBanco} {a.totalPreguntasBanco === 1 ? "pregunta" : "preguntas"} en el banco
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

/** Evaluaciones de una asignatura: el tutor crea borradores y entra al banco; con el curso en solo lectura solo consulta. */
export function TutorEvaluacionesAsignatura({ datos }: { datos: EvaluacionesDeAsignaturaApi }) {
  const { asignatura, curso, soloLectura, evaluaciones } = datos
  const dlg = useDialogos<"crear">()
  return (
    <section aria-labelledby="titulo-evaluaciones" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="titulo-evaluaciones" ref={dlg.encabezado} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance break-words outline-none">
            Evaluaciones de {asignatura.nombre}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="break-words">{curso.nombre}</span>
            <EstadoCursoBadge estado={curso.estado} etiqueta={curso.estadoEtiqueta} />
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" render={<Link href={`/tutor/evaluaciones/${encodeURIComponent(asignatura.id)}/banco`} />}>
            <LibraryBig data-icon="inline-start" />
            Banco de preguntas
          </Button>
          {!soloLectura && (
            <Button onClick={dlg.abrir("crear")}>
              <Plus data-icon="inline-start" />
              Nueva evaluación
            </Button>
          )}
        </div>
      </div>

      {soloLectura && (
        <Alert role="note">
          <Ban />
          <AlertTitle>Solo lectura</AlertTitle>
          <AlertDescription>Con el curso en estado «{curso.estadoEtiqueta}» solo puedes consultar las evaluaciones, el banco y los intentos.</AlertDescription>
        </Alert>
      )}

      {evaluaciones.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ListChecks />
            </EmptyMedia>
            <EmptyTitle>Esta asignatura no tiene evaluaciones</EmptyTitle>
            <EmptyDescription>{soloLectura ? "No hay nada que consultar por ahora." : "Arma primero el banco de preguntas y crea la evaluación como borrador; los estudiantes no la ven hasta que la publiques."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ListaEvaluaciones evaluaciones={evaluaciones} base={`/tutor/evaluaciones/${encodeURIComponent(asignatura.id)}`} />
      )}

      <Dialog open={dlg.abierto} onOpenChange={(o) => !o && dlg.cerrar()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" finalFocus={dlg.enfocarFinal}>
          {dlg.d === "crear" && <DialogoEvaluacion key={dlg.ultimo?.n} asignaturaId={asignatura.id} onCerrar={dlg.cerrar} />}
        </DialogContent>
      </Dialog>
    </section>
  )
}
