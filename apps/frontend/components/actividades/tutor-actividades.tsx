"use client"

import Link from "next/link"
import { Ban, ClipboardList, Inbox, Paperclip, Plus } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { DisponibilidadBadge, useDialogos } from "@/components/actividades/comunes"
import { DialogoActividad } from "@/components/actividades/formulario-actividad"
import { etiquetaModalidad, type ActividadesDeAsignaturaApi, type IndiceActividadesApi, type ResumenActividadApi } from "@/lib/actividades/tipos"

/** Asignaturas que alcanza el tutor, por curso (D-085, D-133). */
export function TutorActividadesIndice({ cursos }: { cursos: IndiceActividadesApi["cursos"] }) {
  const conAsignaturas = cursos.filter((c) => c.asignaturas.length > 0)
  if (conAsignaturas.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox />
          </EmptyMedia>
          <EmptyTitle>Todavía no tienes asignaturas</EmptyTitle>
          <EmptyDescription>Cuando el administrador te asigne a un curso o a una asignatura, podrás crear sus actividades aquí.</EmptyDescription>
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
                    <Link href={`/tutor/actividades/${encodeURIComponent(a.id)}`} className="rounded-sm text-sm font-medium break-words underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:underline focus-visible:outline-none">
                      {a.nombre}
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      {a.totalActividades === 0 ? "Sin actividades" : `${a.totalActividades} ${a.totalActividades === 1 ? "actividad" : "actividades"} · ${a.totalPublicadas} ${a.totalPublicadas === 1 ? "publicada" : "publicadas"}`}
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

/** Lista de actividades. `base` es la ruta a la que se añade el id (el tutor y la consulta de gestión usan rutas distintas). */
export function ListaResumenes({ actividades, base }: { actividades: ResumenActividadApi[]; base: string }) {
  return (
    <ul className="flex flex-col gap-3">
      {actividades.map((a) => (
        <li key={a.id}>
          <Card size="sm">
            <CardContent className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 text-sm font-medium break-words">
                  <Link href={`${base}/${encodeURIComponent(a.id)}`} className="rounded-sm underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:underline focus-visible:outline-none">
                    {a.titulo}
                  </Link>
                </h3>
                <DisponibilidadBadge disponibilidad={a.disponibilidad} />
                <ToneBadge tone={a.modalidad === "grupal" ? "info" : "neutral"}>{etiquetaModalidad[a.modalidad]}</ToneBadge>
              </div>
              <p className="text-xs break-words text-muted-foreground tabular-nums">
                Se publica el {a.fechaPublicacion.texto} · vence el {a.fechaVencimiento.texto}
                {a.conjunto ? ` · ${a.conjunto.nombre}` : ""}
              </p>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                <span>
                  Entregaron {a.entregaron} de {a.esperados}
                </span>
                <span>
                  {a.intentosMaximos} {a.intentosMaximos === 1 ? "intento" : "intentos"}
                </span>
                {a.totalAdjuntos > 0 && (
                  <span className="flex items-center gap-1">
                    <Paperclip className="size-3" aria-hidden />
                    {a.totalAdjuntos} {a.totalAdjuntos === 1 ? "adjunto" : "adjuntos"}
                  </span>
                )}
              </p>
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  )
}

/** Actividades de una asignatura: el tutor crea borradores; con curso en solo lectura solo consulta (D-140). */
export function TutorActividadesAsignatura({ datos }: { datos: ActividadesDeAsignaturaApi }) {
  const { asignatura, curso, soloLectura, actividades, conjuntosDisponibles } = datos
  const dlg = useDialogos<"crear">()
  return (
    <section aria-labelledby="titulo-actividades" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="titulo-actividades" ref={dlg.encabezado} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance break-words outline-none">
            Actividades de {asignatura.nombre}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="break-words">{curso.nombre}</span>
            <EstadoCursoBadge estado={curso.estado} etiqueta={curso.estadoEtiqueta} />
          </p>
        </div>
        {!soloLectura && (
          <Button onClick={dlg.abrir("crear")}>
            <Plus data-icon="inline-start" />
            Nueva actividad
          </Button>
        )}
      </div>

      {soloLectura && (
        <Alert role="note">
          <Ban />
          <AlertTitle>Solo lectura</AlertTitle>
          <AlertDescription>Con el curso en estado «{curso.estadoEtiqueta}» solo puedes consultar las actividades y sus entregas.</AlertDescription>
        </Alert>
      )}

      {actividades.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ClipboardList />
            </EmptyMedia>
            <EmptyTitle>Esta asignatura no tiene actividades</EmptyTitle>
            <EmptyDescription>{soloLectura ? "No hay nada que consultar por ahora." : "Crea una actividad como borrador; los estudiantes no la ven hasta que la publiques."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ListaResumenes actividades={actividades} base={`/tutor/actividades/${encodeURIComponent(asignatura.id)}`} />
      )}

      <Dialog open={dlg.abierto} onOpenChange={(o) => !o && dlg.cerrar()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" finalFocus={dlg.enfocarFinal}>
          {dlg.d === "crear" && <DialogoActividad key={dlg.ultimo?.n} asignaturaId={asignatura.id} conjuntos={conjuntosDisponibles} onCerrar={dlg.cerrar} />}
        </DialogContent>
      </Dialog>
    </section>
  )
}
