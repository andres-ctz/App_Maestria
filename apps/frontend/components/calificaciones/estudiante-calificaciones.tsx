import { CheckCircle2, ChevronDown, Clock, GraduationCap, Info, XCircle } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { ESCALA_CALIFICACION } from "@/lib/config/calificaciones"
import {
  TEXTO_PDF_PENDIENTE,
  TEXTO_PROMEDIO_PENDIENTE,
  etiquetaTipoDetalle,
  fechaCierre,
  textoNota,
  type AsignaturaPublicadaApi,
  type CursoCalificacionesApi,
  type MisCalificacionesApi,
} from "@/lib/calificaciones/tipos"

/** Calificaciones publicadas del estudiante, por curso (§12.6, §12.7). Solo lectura; el promedio del curso no se calcula (P2). */
export function MisCalificacionesVista({ cursos }: { cursos: MisCalificacionesApi["cursos"] }) {
  if (cursos.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <GraduationCap />
          </EmptyMedia>
          <EmptyTitle>Todavía no hay calificaciones publicadas</EmptyTitle>
          <EmptyDescription>Cuando la administración publique las calificaciones de tus asignaturas, las verás aquí.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-6">
      {cursos.map((c) => (
        <CursoCalificaciones key={c.id} curso={c} />
      ))}
      <p className="text-sm text-muted-foreground">{TEXTO_PDF_PENDIENTE}</p>
    </div>
  )
}

function CursoCalificaciones({ curso: c }: { curso: CursoCalificacionesApi }) {
  return (
    <section aria-labelledby={`curso-${c.id}`} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={`curso-${c.id}`} className="text-lg font-semibold tracking-tight break-words">
          {c.nombre}
        </h2>
        <EstadoCursoBadge estado={c.estado} etiqueta={c.estadoEtiqueta} />
      </div>
      {c.soloLectura && (
        <Alert role="note">
          <Info />
          <AlertDescription>Con el curso en estado «{c.estadoEtiqueta}» solo puedes consultar tus calificaciones.</AlertDescription>
        </Alert>
      )}
      {c.asignaturas.length === 0 ? (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Todavía no hay asignaturas con calificaciones publicadas en este curso.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {c.asignaturas.map((a) => (
            <li key={a.asignaturaId}>
              <TarjetaAsignatura asignatura={a} />
            </li>
          ))}
        </ul>
      )}
      {c.pendientes.length > 0 && (
        <section aria-label="Pendientes de publicación" className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Pendiente de publicación</h3>
          <ul className="flex flex-col divide-y rounded-lg border">
            {c.pendientes.map((p) => (
              <li key={p.asignaturaId} className="flex flex-wrap items-center gap-2 p-3">
                <span className="text-sm font-medium break-words">{p.asignatura}</span>
                <ToneBadge tone="neutral">
                  <Clock aria-hidden /> {p.estado}
                </ToneBadge>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
        {TEXTO_PROMEDIO_PENDIENTE}. Todavía no se calcula ni se muestra un promedio.
      </p>
    </section>
  )
}

function TarjetaAsignatura({ asignatura: a }: { asignatura: AsignaturaPublicadaApi }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <h3 className="break-words">{a.asignatura}</h3>
          {a.aprobado === null ? null : a.aprobado ? (
            <ToneBadge tone="success">
              <CheckCircle2 aria-hidden /> Aprueba
            </ToneBadge>
          ) : (
            <ToneBadge tone="danger">
              <XCircle aria-hidden /> No aprueba
            </ToneBadge>
          )}
        </CardTitle>
        <CardDescription>
          Versión {a.numero} · publicada el {fechaCierre(a.publicadoEn)}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-3xl font-semibold tabular-nums">{textoNota(a.notaFinal)}</span>
          <span className="text-sm text-muted-foreground">
            de {ESCALA_CALIFICACION.maximo} · nota mínima {textoNota(a.notaMinima)}
          </span>
        </p>
        <details className="group rounded-lg border">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 text-sm font-medium">
            Detalle por elemento ({a.detalle.length})
            <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="border-t p-3">
            {a.detalle.length === 0 ? <p className="text-sm text-muted-foreground">Esta asignatura no tiene detalle.</p> : <Detalle detalle={a.detalle} nombre={a.asignatura} />}
          </div>
        </details>
      </CardContent>
    </Card>
  )
}

function Detalle({ detalle, nombre }: { detalle: AsignaturaPublicadaApi["detalle"]; nombre: string }) {
  return (
    <ul className="flex flex-col divide-y" aria-label={`Detalle de ${nombre}`}>
      {detalle.map((d, i) => (
        <li key={`${d.titulo}-${i}`} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
          <span className="text-sm font-medium break-words">{d.titulo}</span>
          <span className="text-xs text-muted-foreground">
            {etiquetaTipoDetalle(d.tipo)}
            {d.categoria ? ` · ${d.categoria}` : ""}
          </span>
          <dl className="grid grid-cols-3 gap-2 text-sm">
            <Cifra etiqueta="Puntos" valor={textoNota(d.puntos)} />
            <Cifra etiqueta="Nota" valor={textoNota(d.nota)} />
            <Cifra etiqueta="Aporte" valor={textoNota(d.aporte)} />
          </dl>
        </li>
      ))}
    </ul>
  )
}

function Cifra({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="tabular-nums">{valor}</dd>
    </div>
  )
}
