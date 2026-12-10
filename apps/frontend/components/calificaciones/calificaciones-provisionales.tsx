import Link from "next/link"
import { AlertTriangle, CheckCircle2, ClipboardCheck, XCircle } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToneBadge } from "@/components/status/status-badge"
import { claseEnlace } from "@/components/evaluaciones/comunes"
import { ESCALA_CALIFICACION } from "@/lib/config/calificaciones"
import {
  ETIQUETA_TIPO,
  TEXTO_ESTADO_CELDA,
  TEXTO_MOTIVO_SIN_NOTA,
  enlaceElemento,
  mostrarCondicionesCierre,
  textoAvisoCalculo,
  textoNota,
  textoPuntosApi,
  type CeldaCalculoApi,
  type EstudianteCalculoApi,
  type HistorialCierresApi,
  type VistaCalculoApi,
} from "@/lib/calificaciones/tipos"
import { BloqueCierre } from "./bloque-cierre"
import type { ModoPlan } from "./plan-asignatura"

/** Calificaciones provisionales y condiciones de cierre (§12.3, §12.4, §12.9). El cierre lo hace el administrador (§12.5). */
export function CalificacionesProvisionales({ calculo, error, modo, historial = null }: { calculo: VistaCalculoApi | null; error?: string; modo: ModoPlan; historial?: HistorialCierresApi | null }) {
  return (
    <section aria-labelledby="titulo-provisionales" className="flex flex-col gap-4">
      <h2 id="titulo-provisionales" className="flex items-center gap-2 font-heading text-lg font-semibold">
        <ClipboardCheck className="size-5 shrink-0" aria-hidden />
        Calificaciones provisionales
      </h2>
      {!calculo ? (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>No se pudieron cargar las calificaciones provisionales</AlertTitle>
          <AlertDescription>{error ?? "Inténtalo de nuevo más tarde."}</AlertDescription>
        </Alert>
      ) : (
        <>
          <Alert role="status">
            <AlertTriangle />
            <AlertTitle>{textoAvisoCalculo(calculo.cierreVigente)}</AlertTitle>
            <AlertDescription>
              Las notas se calculan con las calificaciones publicadas y pueden cambiar. Escala de {ESCALA_CALIFICACION.minimo} a {ESCALA_CALIFICACION.maximo}; la nota mínima de aprobación es {calculo.notaMinima} puntos.
            </AlertDescription>
          </Alert>
          <TablaProvisional calculo={calculo} />
          <CondicionesCierre calculo={calculo} modo={modo} historial={historial} />
        </>
      )}
    </section>
  )
}

function TablaProvisional({ calculo }: { calculo: VistaCalculoApi }) {
  const { elementos, estudiantes } = calculo
  if (estudiantes.length === 0) {
    return <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">La asignatura todavía no tiene estudiantes matriculados.</p>
  }
  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableCaption>Calificaciones provisionales por estudiante, con una columna por elemento ponderado.</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Estudiante</TableHead>
              {elementos.map((e) => (
                <TableHead scope="col" key={e.ponderacionId} className="min-w-32 whitespace-normal">
                  <span className="block font-medium break-words">{e.titulo}</span>
                  <span className="block text-xs font-normal text-muted-foreground">
                    {e.categoria} · {textoPuntosApi(e.puntos)} puntos
                  </span>
                </TableHead>
              ))}
              <TableHead scope="col" className="min-w-56">
                Nota provisional
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {estudiantes.map((s) => (
              <TableRow key={s.matriculaId}>
                <TableHead scope="row" className="min-w-44 whitespace-normal font-medium">
                  <Nombre s={s} />
                </TableHead>
                {elementos.map((e, i) => (
                  <TableCell key={e.ponderacionId} className="tabular-nums">
                    <Celda celda={s.elementos[i]} />
                  </TableCell>
                ))}
                <TableCell className="min-w-56 whitespace-normal">
                  <NotaFinal s={s} notaMinima={calculo.notaMinima} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="flex flex-col gap-3 md:hidden" aria-label="Calificaciones provisionales por estudiante">
        {estudiantes.map((s) => (
          <li key={s.matriculaId} className="flex flex-col gap-3 rounded-tarjeta esmerilado p-3">
            <span className="text-sm font-medium break-words">
              <Nombre s={s} />
            </span>
            <dl className="flex flex-col gap-2">
              {elementos.map((e, i) => (
                <div key={e.ponderacionId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <dt className="min-w-0 text-xs text-muted-foreground">
                    <span className="break-words">{e.titulo}</span> · {e.categoria} · {textoPuntosApi(e.puntos)} puntos
                  </dt>
                  <dd className="text-sm tabular-nums">
                    <Celda celda={s.elementos[i]} />
                  </dd>
                </div>
              ))}
            </dl>
            <div className="border-t pt-2">
              <p className="mb-1 text-xs text-muted-foreground">Nota provisional</p>
              <NotaFinal s={s} notaMinima={calculo.notaMinima} />
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

function Nombre({ s }: { s: EstudianteCalculoApi }) {
  return (
    <>
      <span className="break-words">
        {s.apellidos} {s.nombres}
      </span>
      {s.estadoMatricula === "finalizada" && <span className="ml-2 text-xs font-normal text-muted-foreground">Matrícula finalizada</span>}
    </>
  )
}

function Celda({ celda }: { celda?: CeldaCalculoApi }) {
  if (!celda) return <span className="text-muted-foreground">—</span>
  if (celda.estado === "calificada") return <span className="font-medium">{textoNota(celda.nota)}</span>
  return <span className="text-muted-foreground">{TEXTO_ESTADO_CELDA[celda.estado]}</span>
}

/** Aprobado y no aprobado se distinguen por icono y texto, no solo por color. */
function NotaFinal({ s, notaMinima }: { s: EstudianteCalculoApi; notaMinima: number }) {
  if (s.notaProvisional === null) {
    return <span className="text-sm text-muted-foreground">{s.motivoSinNota ? TEXTO_MOTIVO_SIN_NOTA[s.motivoSinNota] : "Sin nota provisional."}</span>
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-semibold tabular-nums">{textoNota(s.notaProvisional)}</span>
      {s.aprobado === null ? null : s.aprobado ? (
        <ToneBadge tone="success">
          <CheckCircle2 aria-hidden /> Aprueba
        </ToneBadge>
      ) : (
        <ToneBadge tone="danger">
          <XCircle aria-hidden /> No aprueba
        </ToneBadge>
      )}
      <span className="sr-only">{`frente a la nota mínima de ${notaMinima} puntos`}</span>
    </span>
  )
}

function CondicionesCierre({ calculo, modo, historial }: { calculo: VistaCalculoApi; modo: ModoPlan; historial: HistorialCierresApi | null }) {
  const { puedeCerrar, motivos } = calculo.precondiciones
  const bloque = modo === "admin" && <BloqueCierre asignaturaId={calculo.asignatura.id} puedeCerrar={puedeCerrar} cierre={calculo.cierreVigente} version={historial?.cierres.find((c) => c.id === calculo.cierreVigente?.id) ?? null} />
  // Con el cierre vigente solo queda el bloque de cierre: ni la insignia ni las condiciones aplican (I1).
  if (!mostrarCondicionesCierre(calculo.cierreVigente)) {
    return bloque ? (
      <Card>
        <CardHeader>
          <CardTitle>
            <h3>Cierre de las calificaciones</h3>
          </CardTitle>
        </CardHeader>
        <CardContent>{bloque}</CardContent>
      </Card>
    ) : null
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <h3>Condiciones para cerrar</h3>
          {puedeCerrar ? (
            <ToneBadge tone="success">
              <CheckCircle2 aria-hidden /> Se puede cerrar
            </ToneBadge>
          ) : (
            <ToneBadge tone="warning">
              <AlertTriangle aria-hidden /> Aún no se puede cerrar
            </ToneBadge>
          )}
        </CardTitle>
        <CardDescription>{modo === "admin" ? "Al cerrar se congelan las calificaciones, las ponderaciones y los plazos de la asignatura." : "El cierre de la asignatura lo realiza la administración."}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {bloque}
        {motivos.length === 0 ? (
          <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">No hay condiciones pendientes.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg border">
            {motivos.map((m) => (
              <li key={m.codigo} className="flex flex-col gap-2 p-3">
                <p className="text-sm font-medium break-words">
                  {m.texto}
                  {m.cantidad !== null && <span className="ml-2 text-muted-foreground tabular-nums">({m.cantidad})</span>}
                </p>
                {m.elementos.length > 0 && (
                  <ul className="flex flex-col">
                    {m.elementos.map((e) => (
                      <li key={`${e.tipo}-${e.id}`} className="text-sm">
                        <Link href={enlaceElemento(modo, calculo.asignatura, e)} className={`${claseEnlace} inline-flex min-h-11 items-center break-words`}>
                          {e.titulo}
                          <span className="ml-2 text-xs text-muted-foreground no-underline">{ETIQUETA_TIPO[e.tipo]}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
