import { CheckCircle2, History, XCircle } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToneBadge } from "@/components/status/status-badge"
import { ETIQUETA_ESTADO_CIERRE, fechaHoraCierre, nombrePersona, textoNota, type CierreApi, type EstadoCierre, type HistorialCierresApi } from "@/lib/calificaciones/tipos"

const TONO: Record<EstadoCierre, "success" | "warning" | "info"> = { cerrado: "success", reabierto: "warning", publicado: "info" }

/** Historial de versiones de cierre (§12.5, §12.7), de la más reciente a la primera. Solo lectura. */
export function HistorialCierres({ historial, error }: { historial: HistorialCierresApi | null; error?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <History className="size-4 shrink-0" aria-hidden />
          <h2>Historial de cierres</h2>
        </CardTitle>
        <CardDescription>Cada cierre guarda una versión con la nota final de cada estudiante.</CardDescription>
      </CardHeader>
      <CardContent>
        {!historial ? (
          <Alert variant="destructive">
            <AlertTitle>No se pudo cargar el historial de cierres</AlertTitle>
            <AlertDescription>{error ?? "Inténtalo de nuevo más tarde."}</AlertDescription>
          </Alert>
        ) : historial.cierres.length === 0 ? (
          <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">La asignatura todavía no se ha cerrado.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {historial.cierres.map((c) => (
              <li key={c.id}>
                <Version cierre={c} />
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}

function Version({ cierre: c }: { cierre: CierreApi }) {
  return (
    <section aria-label={`Versión ${c.numero}`} className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">Versión {c.numero}</h3>
        <ToneBadge tone={TONO[c.estado]}>{ETIQUETA_ESTADO_CIERRE[c.estado]}</ToneBadge>
        {c.vigente && <ToneBadge tone="neutral">Vigente</ToneBadge>}
      </div>
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
        <Dato etiqueta="Cerrada" valor={`${fechaHoraCierre(c.cerradoEn)} por ${nombrePersona(c.cerradoPor)}`} />
        {c.reabiertoEn && <Dato etiqueta="Reabierta" valor={`${fechaHoraCierre(c.reabiertoEn)} por ${nombrePersona(c.reabiertoPor)}`} />}
        {c.publicadoEn && <Dato etiqueta="Publicada" valor={`${fechaHoraCierre(c.publicadoEn)} por ${nombrePersona(c.publicadoPor)}`} />}
        <Dato etiqueta="Nota mínima usada" valor={textoNota(c.notaMinima)} />
        {c.motivoReapertura && <Dato etiqueta="Motivo de la reapertura" valor={c.motivoReapertura} ancho />}
      </dl>
      <details className="group rounded-lg border">
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Resultados ({c.resultados.length})</summary>
        <div className="border-t p-3">
          <Resultados cierre={c} />
        </div>
      </details>
    </section>
  )
}

function Dato({ etiqueta, valor, ancho }: { etiqueta: string; valor: string; ancho?: boolean }) {
  return (
    <div className={`flex min-w-0 flex-col gap-0.5 ${ancho ? "sm:col-span-2" : ""}`}>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="break-words">{valor}</dd>
    </div>
  )
}

function Resultados({ cierre: c }: { cierre: CierreApi }) {
  if (c.resultados.length === 0) return <p className="text-sm text-muted-foreground">Esta versión no tiene resultados.</p>
  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableCaption>Resultados de la versión {c.numero}.</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Estudiante</TableHead>
              <TableHead scope="col">Nota final</TableHead>
              <TableHead scope="col">Resultado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {c.resultados.map((r) => (
              <TableRow key={r.matriculaId}>
                <TableHead scope="row" className="whitespace-normal font-medium break-words">
                  {r.apellidos} {r.nombres}
                </TableHead>
                <TableCell className="tabular-nums">{textoNota(r.notaFinal)}</TableCell>
                <TableCell>
                  <Aprobacion aprobado={r.aprobado} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="flex flex-col divide-y rounded-lg border md:hidden" aria-label={`Resultados de la versión ${c.numero}`}>
        {c.resultados.map((r) => (
          <li key={r.matriculaId} className="flex flex-col gap-1 p-3">
            <span className="text-sm font-medium break-words">
              {r.apellidos} {r.nombres}
            </span>
            <span className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold tabular-nums">{textoNota(r.notaFinal)}</span>
              <Aprobacion aprobado={r.aprobado} />
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

/** Aprobado y no aprobado se distinguen por icono y texto, no solo por color. */
function Aprobacion({ aprobado }: { aprobado: boolean | null }) {
  if (aprobado === null) return <span className="text-sm text-muted-foreground">—</span>
  return aprobado ? (
    <ToneBadge tone="success">
      <CheckCircle2 aria-hidden /> Aprueba
    </ToneBadge>
  ) : (
    <ToneBadge tone="danger">
      <XCircle aria-hidden /> No aprueba
    </ToneBadge>
  )
}
