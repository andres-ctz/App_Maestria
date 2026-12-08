import Link from "next/link"
import { CalendarDays, ClipboardList, Info, Users } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { DisponibilidadBadge, EstadoEntregaBadge } from "@/components/actividades/comunes"
import { aprueba, etiquetaModalidad, notaLegible, proximasEntregas, textoIntentos, textoMotivoSinEntrega, textoVencimiento, type MisActividadesApi, type ResumenEstudianteApi } from "@/lib/actividades/tipos"

const href = (id: string) => `/estudiante/actividades/${encodeURIComponent(id)}`

/** Actividades publicadas de los cursos del estudiante, por curso y asignatura (D-139). Las no publicadas no aparecen. */
export function MisActividadesLista({ cursos, ahora }: { cursos: MisActividadesApi["cursos"]; ahora: Date }) {
  const hay = cursos.some((c) => c.asignaturas.some((a) => a.actividades.length > 0))
  if (!hay) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ClipboardList />
          </EmptyMedia>
          <EmptyTitle>Todavía no hay actividades</EmptyTitle>
          <EmptyDescription>Cuando tus tutores publiquen actividades en las asignaturas de tu curso, las verás aquí.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-6">
      {cursos.map((c) => (
        <section key={c.id} aria-labelledby={`curso-${c.id}`} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`curso-${c.id}`} className="text-lg font-semibold tracking-tight break-words">
              {c.nombre}
            </h2>
            <EstadoCursoBadge estado={c.estado} etiqueta={c.estadoEtiqueta} />
          </div>
          {c.soloLectura && (
            <Alert role="note">
              <Info />
              <AlertDescription>Con el curso en estado «{c.estadoEtiqueta}» solo puedes consultar las actividades y tus entregas.</AlertDescription>
            </Alert>
          )}
          {c.asignaturas
            .filter((a) => a.actividades.length > 0)
            .map((a) => (
              <div key={a.id} className="flex flex-col gap-2">
                <h3 className="text-sm font-medium break-words">{a.nombre}</h3>
                <ul className="flex flex-col gap-3">
                  {[...a.actividades]
                    .sort((x, y) => x.fechaVencimiento.iso.localeCompare(y.fechaVencimiento.iso))
                    .map((x) => (
                      <li key={x.id}>
                        <FilaActividad a={x} ahora={ahora} />
                      </li>
                    ))}
                </ul>
              </div>
            ))}
        </section>
      ))}
    </div>
  )
}

function FilaActividad({ a, ahora }: { a: ResumenEstudianteApi; ahora: Date }) {
  const motivo = textoMotivoSinEntrega(a.motivoSinEntrega)
  return (
    <Card size="sm">
      <CardContent className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="min-w-0 text-sm font-medium break-words">
            <Link href={href(a.id)} className="rounded-sm underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:underline focus-visible:outline-none">
              {a.titulo}
            </Link>
          </h4>
          <EstadoEntregaBadge estado={a.estado} />
          <DisponibilidadBadge disponibilidad={a.disponibilidad} />
          {a.plazoExtendido && <ToneBadge tone="info">Plazo extendido</ToneBadge>}
          {a.nota !== null && (
            <ToneBadge tone={aprueba(a.nota) ? "success" : "warning"}>
              <span className="tabular-nums">Nota {notaLegible(a.nota)}</span>
            </ToneBadge>
          )}
          <ToneBadge tone={a.modalidad === "grupal" ? "info" : "neutral"}>{etiquetaModalidad[a.modalidad]}</ToneBadge>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
          <span className="flex items-center gap-1">
            <CalendarDays className="size-3.5" aria-hidden />
            Vence el {a.fechaVencimiento.texto}
            {a.disponibilidad === "abierta" ? ` · ${textoVencimiento(a.fechaVencimiento.iso, ahora)}` : ""}
          </span>
          <span>{textoIntentos(a.intentosUsados, a.intentosMaximos)}</span>
          {a.ultimoEnvio && <span>Último envío: {a.ultimoEnvio.texto}</span>}
        </p>
        {a.actualizadaEn && <p className="text-xs text-muted-foreground tabular-nums">Actualizada el {a.actualizadaEn.texto}</p>}
        {a.sinGrupo && (
          <p className="flex items-center gap-1.5 text-xs">
            <Users className="size-3.5 shrink-0" aria-hidden />
            Aún no tienes grupo en esta actividad: no puedes entregar hasta que tu tutor te asigne uno.
          </p>
        )}
        {!a.puedeEntregar && motivo && !a.sinGrupo && <p className="text-xs text-muted-foreground">{motivo}</p>}
      </CardContent>
    </Card>
  )
}

/** «Próximas entregas» de Mi curso con datos reales: actividades abiertas por orden de vencimiento, con los días que faltan en hora de Ecuador. */
export function ProximasEntregas({ cursos, ahora, className }: { cursos: MisActividadesApi["cursos"]; ahora: Date; className?: string }) {
  const proximas = proximasEntregas(cursos)
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>
          <h2>Próximas entregas</h2>
        </CardTitle>
        <CardDescription>Actividades abiertas, por fecha de vencimiento</CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" render={<Link href="/estudiante/actividades" />}>
            Ver todas
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {proximas.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tienes actividades abiertas por ahora.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {proximas.map(({ actividad: a, asignatura, curso }) => (
              <li key={a.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-3">
                <div className="flex min-w-0 flex-1 flex-col">
                  <Link href={href(a.id)} className="rounded-sm text-sm font-medium break-words underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:underline focus-visible:outline-none">
                    {a.titulo}
                  </Link>
                  <span className="text-xs break-words text-muted-foreground tabular-nums">
                    {asignatura} · {curso} · vence el {a.fechaVencimiento.texto}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <EstadoEntregaBadge estado={a.estado} />
                  <ToneBadge tone="info">{textoVencimiento(a.fechaVencimiento.iso, ahora)}</ToneBadge>
                  {a.plazoExtendido && <ToneBadge tone="info">Plazo extendido</ToneBadge>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
