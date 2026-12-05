"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { CheckCircle2, Lock, Send, XCircle } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ToneBadge } from "@/components/status/status-badge"
import { claseEnlace } from "@/components/evaluaciones/comunes"
import { cerrarCursoAction, publicarCursoAction } from "@/lib/calificaciones/actions"
import { MENSAJE_PUBLICACION_IRREVERSIBLE, YA_HECHO_CIERRE, YA_HECHO_PUBLICACION, type LoteCierresApi, type LotePublicacionesApi } from "@/lib/calificaciones/tipos"
import type { CursoResumenApi } from "@/lib/cursos/tipos"

/** Cierre en lote de todas las asignaturas de un curso (§12.5). Cada asignatura se cierra por separado: unas pueden quedar sin cerrar. */
export function CierresPorCurso({ cursos, error }: { cursos: CursoResumenApi[] | null; error?: string }) {
  const router = useRouter()
  const [cursoId, setCursoId] = useState("")
  const [confirmar, setConfirmar] = useState(false)
  const [lote, setLote] = useState<LoteCierresApi | null>(null)
  const [confirmarPub, setConfirmarPub] = useState(false)
  const [lotePub, setLotePub] = useState<LotePublicacionesApi | null>(null)
  const [fallo, setFallo] = useState<string | null>(null)
  const [pendiente, startTransition] = useTransition()
  const curso = cursos?.find((c) => c.id === cursoId) ?? null
  const items = (cursos ?? []).map((c) => ({ value: c.id, label: `${c.nombre} · ${c.periodo.nombre}` }))

  function ejecutar() {
    if (!curso) return
    setFallo(null)
    startTransition(async () => {
      const r = await cerrarCursoAction(curso.id)
      setConfirmar(false)
      if (r.ok) {
        setLote(r.lote)
        setLotePub(null)
        toast.success(`Cierre en lote: ${r.lote.cerradas} cerradas, ${r.lote.noCerradas} sin cerrar`)
        router.refresh()
      } else {
        setLote(null)
        setFallo(r.mensaje)
      }
    })
  }

  function publicar() {
    if (!curso) return
    setFallo(null)
    startTransition(async () => {
      const r = await publicarCursoAction(curso.id)
      setConfirmarPub(false)
      if (r.ok) {
        setLote(null)
        setLotePub(r.lote)
        toast.success(`Publicación en lote: ${r.lote.publicadas} publicadas, ${r.lote.noPublicadas} sin publicar`)
        router.refresh()
      } else {
        setLotePub(null)
        setFallo(r.mensaje)
      }
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Cierres por curso</h2>
        </CardTitle>
        <CardDescription>Cierra de una vez todas las asignaturas de un curso. Las que no cumplan las condiciones quedan sin cerrar y se indican abajo. También puedes cerrar una asignatura desde su plan de calificación.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!cursos ? (
          <Alert variant="destructive">
            <AlertTitle>No se pudo cargar la lista de cursos</AlertTitle>
            <AlertDescription>{error ?? "Inténtalo de nuevo más tarde."}</AlertDescription>
          </Alert>
        ) : cursos.length === 0 ? (
          <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Todavía no hay cursos.</p>
        ) : (
          <>
            <Field>
              <FieldLabel id="cierres-curso-etiqueta">Curso</FieldLabel>
              <Select
                items={items}
                value={cursoId || null}
                onValueChange={(v) => {
                  setCursoId((v as string) ?? "")
                  setLote(null)
                  setLotePub(null)
                  setFallo(null)
                }}
              >
                <SelectTrigger className="min-h-11 w-full sm:max-w-xl" aria-labelledby="cierres-curso-etiqueta">
                  <SelectValue placeholder="Elige un curso" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {items.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Button className="min-h-11 self-start" disabled={!curso || pendiente} onClick={() => setConfirmar(true)}>
              <Lock data-icon="inline-start" />
              Cerrar todas las asignaturas del curso
            </Button>
            <Button variant="outline" className="min-h-11 self-start" disabled={!curso || pendiente} onClick={() => setConfirmarPub(true)}>
              <Send data-icon="inline-start" />
              Publicar las asignaturas cerradas del curso
            </Button>
          </>
        )}

        {/* Un solo anuncio: el fallo es `alert`; en cada resultado solo el resumen es región viva (`status`). */}
        <div className="flex flex-col gap-3">
          {fallo && (
            <p role="alert" className="text-sm text-destructive">
              {fallo}
            </p>
          )}
          {lote && <ResultadoLote lote={lote} />}
          {lotePub && <ResultadoPublicacion lote={lotePub} />}
        </div>
      </CardContent>

      <AlertDialog open={confirmar} onOpenChange={(o) => !o && !pendiente && setConfirmar(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Cerrar todas las asignaturas de «{curso?.nombre}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Se intentará cerrar cada asignatura del curso. Las cerradas congelan sus calificaciones, ponderaciones y plazos (D-166) y guardan una versión en el historial; las que tengan condiciones pendientes quedan sin cerrar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={pendiente}>
              Cancelar
            </AlertDialogCancel>
            <Button className="min-h-11" disabled={pendiente} onClick={ejecutar}>
              {pendiente ? "Cerrando…" : "Cerrar todas"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmarPub} onOpenChange={(o) => !o && !pendiente && setConfirmarPub(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Publicar las asignaturas cerradas de «{curso?.nombre}»?</AlertDialogTitle>
            <AlertDialogDescription>
              {MENSAJE_PUBLICACION_IRREVERSIBLE} Se publican todas las asignaturas cerradas del curso, no solo una; las que no estén cerradas o ya estén publicadas quedan como están y se indican abajo. Una versión publicada ya no se puede reabrir.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={pendiente}>
              Cancelar
            </AlertDialogCancel>
            <Button className="min-h-11" disabled={pendiente} onClick={publicar}>
              {pendiente ? "Publicando…" : "Publicar"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

function ResultadoPublicacion({ lote }: { lote: LotePublicacionesApi }) {
  return (
    <section aria-label={`Resultado de la publicación de ${lote.curso}`} className="flex flex-col gap-2">
      <p role="status" className="text-sm font-medium">
        {lote.publicadas} {lote.publicadas === 1 ? "asignatura publicada" : "asignaturas publicadas"}, {lote.noPublicadas} sin publicar.
      </p>
      <ul className="flex flex-col divide-y rounded-lg border">
        {lote.resultados.map((r) => (
          <li key={r.asignaturaId} className="flex flex-col gap-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium break-words">{r.asignatura}</span>
              {r.estado === "publicado" ? (
                <ToneBadge tone="success">
                  <CheckCircle2 aria-hidden /> Publicada{r.numero !== null ? ` (versión ${r.numero})` : ""}
                </ToneBadge>
              ) : YA_HECHO_PUBLICACION.includes(r.codigo) ? (
                <ToneBadge tone="neutral">Ya publicada</ToneBadge>
              ) : (
                <ToneBadge tone="warning">
                  <XCircle aria-hidden /> No publicada
                </ToneBadge>
              )}
            </div>
            {r.estado === "no-publicado" && !YA_HECHO_PUBLICACION.includes(r.codigo) && (
              <>
                <p className="text-sm break-words">{r.mensaje}</p>
                <Link href={`/calificaciones/asignaturas/${encodeURIComponent(r.asignaturaId)}`} className={`${claseEnlace} inline-flex min-h-11 items-center self-start text-sm`}>
                  Abrir el plan de {r.asignatura}
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function ResultadoLote({ lote }: { lote: LoteCierresApi }) {
  return (
    <section aria-label={`Resultado del cierre de ${lote.curso}`} className="flex flex-col gap-2">
      <p role="status" className="text-sm font-medium">
        {lote.cerradas} {lote.cerradas === 1 ? "asignatura cerrada" : "asignaturas cerradas"}, {lote.noCerradas} sin cerrar.
      </p>
      <ul className="flex flex-col divide-y rounded-lg border">
        {lote.resultados.map((r) => (
          <li key={r.asignaturaId} className="flex flex-col gap-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium break-words">{r.asignatura}</span>
              {r.estado === "cerrado" ? (
                <ToneBadge tone="success">
                  <CheckCircle2 aria-hidden /> Cerrada{r.numero !== null ? ` (versión ${r.numero})` : ""}
                </ToneBadge>
              ) : YA_HECHO_CIERRE.includes(r.codigo) ? (
                <ToneBadge tone="neutral">Ya cerrada</ToneBadge>
              ) : (
                <ToneBadge tone="warning">
                  <XCircle aria-hidden /> No cerrada
                </ToneBadge>
              )}
            </div>
            {r.estado === "no-cerrado" && !YA_HECHO_CIERRE.includes(r.codigo) && (
              <>
                {r.motivos.length > 0 ? (
                  <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
                    {r.motivos.map((m) => (
                      <li key={m.codigo} className="break-words">
                        {m.texto}
                        {m.cantidad !== null && <span className="ml-2 text-muted-foreground tabular-nums">({m.cantidad})</span>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm break-words">{r.mensaje}</p>
                )}
                <Link href={`/calificaciones/asignaturas/${encodeURIComponent(r.asignaturaId)}`} className={`${claseEnlace} inline-flex min-h-11 items-center self-start text-sm`}>
                  Abrir el plan de {r.asignatura}
                </Link>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
