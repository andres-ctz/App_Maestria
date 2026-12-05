"use client"

import { useId, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Lock, LockOpen, Send } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { cerrarAsignaturaAction, publicarCierreAction, reabrirCierreAction } from "@/lib/calificaciones/actions"
import { ETIQUETA_ESTADO_CIERRE, MAX_MOTIVO, MENSAJE_PUBLICACION_IRREVERSIBLE, fechaHoraCierre, nombrePersona, puedePublicar, validarMotivoReapertura, type CierreApi, type CierreVigenteApi, type MotivoCierreApi } from "@/lib/calificaciones/tipos"

const ID_TITULO_CERRAR = "titulo-cerrar-calificaciones"
const ID_TITULO_PUBLICAR = "titulo-publicar-calificaciones"
const ID_TITULO_REABRIR = "titulo-reabrir-calificaciones"

/** Cierre y reapertura de las calificaciones de la asignatura (§12.5). Solo el administrador; el backend vuelve a exigir el rol. */
export function BloqueCierre({ asignaturaId, puedeCerrar, cierre, version = null }: { asignaturaId: string; puedeCerrar: boolean; cierre: CierreVigenteApi | null; version?: CierreApi | null }) {
  const [dialogo, setDialogo] = useState<"cerrar" | "reabrir" | "publicar" | null>(null)
  const publicado = cierre?.estado === "publicado"
  return (
    <div className="flex flex-col gap-3">
      {cierre && publicado ? (
        <Alert role="status">
          <Send />
          <AlertTitle>
            {version?.publicadoEn ? `Publicadas el ${fechaHoraCierre(version.publicadoEn)} por ${nombrePersona(version.publicadoPor)}` : `Publicadas (versión ${cierre.numero})`}
          </AlertTitle>
          <AlertDescription>Los estudiantes ya ven su nota final. Una versión publicada no se reabre; las calificaciones, las ponderaciones y los plazos siguen congelados.</AlertDescription>
        </Alert>
      ) : cierre ? (
        <Alert role="status">
          <Lock />
          <AlertTitle>
            Cerrada (versión {cierre.numero}) el {fechaHoraCierre(cierre.cerradoEn)} por {nombrePersona(cierre.cerradoPor)}
          </AlertTitle>
          <AlertDescription>
            Estado: {ETIQUETA_ESTADO_CIERRE[cierre.estado]}. Las calificaciones, las ponderaciones y los plazos de la asignatura están congelados.
          </AlertDescription>
        </Alert>
      ) : null}
      {cierre ? (
        <div className="flex flex-wrap gap-2">
          {puedePublicar(cierre) && (
            <Button className="min-h-11" onClick={() => setDialogo("publicar")}>
              <Send data-icon="inline-start" />
              Publicar calificaciones
            </Button>
          )}
          {cierre.permisos.reabrir && !publicado && (
            <Button variant="outline" className="min-h-11" onClick={() => setDialogo("reabrir")}>
              <LockOpen data-icon="inline-start" />
              Reabrir
            </Button>
          )}
        </div>
      ) : (
        <Button className="min-h-11 self-start aria-disabled:pointer-events-none aria-disabled:opacity-50" aria-disabled={!puedeCerrar || undefined} aria-describedby={puedeCerrar ? undefined : "ayuda-cerrar"} onClick={() => puedeCerrar && setDialogo("cerrar")}>
          <Lock data-icon="inline-start" />
          Cerrar calificaciones
        </Button>
      )}
      {!cierre && !puedeCerrar && (
        <p id="ayuda-cerrar" className="text-sm text-muted-foreground">
          El botón se habilita cuando no queden condiciones pendientes.
        </p>
      )}
      {dialogo === "cerrar" && <DialogoCerrar asignaturaId={asignaturaId} onClose={() => setDialogo(null)} />}
      {dialogo === "publicar" && cierre && <DialogoPublicar asignaturaId={asignaturaId} cierre={cierre} onClose={() => setDialogo(null)} />}
      {dialogo === "reabrir" && cierre && <DialogoReabrir asignaturaId={asignaturaId} cierre={cierre} onClose={() => setDialogo(null)} />}
    </div>
  )
}

function DialogoCerrar({ asignaturaId, onClose }: { asignaturaId: string; onClose: () => void }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [motivos, setMotivos] = useState<MotivoCierreApi[]>([])
  const [pendiente, startTransition] = useTransition()

  function confirmar() {
    setError(null)
    setMotivos([])
    startTransition(async () => {
      const r = await cerrarAsignaturaAction(asignaturaId)
      if (r.ok) {
        toast.success("Calificaciones cerradas")
        onClose()
        router.refresh()
      } else {
        setError(r.mensaje)
        setMotivos(r.motivos ?? [])
      }
    })
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" initialFocus={() => document.getElementById(ID_TITULO_CERRAR) ?? true}>
        <DialogHeader>
          <DialogTitle id={ID_TITULO_CERRAR} tabIndex={-1} className="outline-none">
            ¿Cerrar las calificaciones de la asignatura?
          </DialogTitle>
          <DialogDescription>
            El cierre congela las calificaciones, las ponderaciones y los plazos de la asignatura (D-166): nadie podrá cambiarlos mientras esté cerrada. La versión del cierre, con la nota final de cada estudiante, queda guardada en el historial. Solo la administración puede reabrirla, con un motivo.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {motivos.length > 0 && (
            <ul className="flex flex-col gap-1 rounded-lg border p-3 text-sm">
              {motivos.map((m) => (
                <li key={m.codigo} className="break-words">
                  {m.texto}
                  {m.cantidad !== null && <span className="ml-2 text-muted-foreground tabular-nums">({m.cantidad})</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" className="min-h-11" disabled={pendiente} />}>Cancelar</DialogClose>
          <Button type="button" className="min-h-11" disabled={pendiente} onClick={confirmar}>
            {pendiente ? "Cerrando…" : "Cerrar calificaciones"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DialogoPublicar({ asignaturaId, cierre, onClose }: { asignaturaId: string; cierre: CierreVigenteApi; onClose: () => void }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pendiente, startTransition] = useTransition()

  function confirmar() {
    setError(null)
    startTransition(async () => {
      const r = await publicarCierreAction(asignaturaId, cierre.id)
      if (r.ok) {
        toast.success("Calificaciones publicadas")
        onClose()
        router.refresh()
      } else setError(r.mensaje)
    })
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" initialFocus={() => document.getElementById(ID_TITULO_PUBLICAR) ?? true}>
        <DialogHeader>
          <DialogTitle id={ID_TITULO_PUBLICAR} tabIndex={-1} className="outline-none">
            ¿Publicar las calificaciones de la versión {cierre.numero}?
          </DialogTitle>
          <DialogDescription>{MENSAJE_PUBLICACION_IRREVERSIBLE} Una versión publicada ya no se puede reabrir.</DialogDescription>
        </DialogHeader>
        <div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" className="min-h-11" disabled={pendiente} />}>Cancelar</DialogClose>
          <Button type="button" className="min-h-11" disabled={pendiente} onClick={confirmar}>
            {pendiente ? "Publicando…" : "Publicar calificaciones"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DialogoReabrir({ asignaturaId, cierre, onClose }: { asignaturaId: string; cierre: CierreVigenteApi; onClose: () => void }) {
  const router = useRouter()
  const id = useId().replace(/:/g, "")
  const [motivo, setMotivo] = useState("")
  const [intentado, setIntentado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendiente, startTransition] = useTransition()
  const problema = validarMotivoReapertura(motivo)
  const mostrar = intentado ? problema : null

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    setIntentado(true)
    setError(null)
    if (problema) return
    startTransition(async () => {
      const r = await reabrirCierreAction(asignaturaId, cierre.id, motivo)
      if (r.ok) {
        toast.success("Calificaciones reabiertas")
        onClose()
        router.refresh()
      } else setError(r.mensaje)
    })
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" initialFocus={() => document.getElementById(ID_TITULO_REABRIR) ?? true}>
        <form className="flex flex-col gap-4" onSubmit={enviar} noValidate>
          <DialogHeader>
            <DialogTitle id={ID_TITULO_REABRIR} tabIndex={-1} className="outline-none">
              ¿Reabrir la versión {cierre.numero}?
            </DialogTitle>
            <DialogDescription>La asignatura vuelve a admitir cambios en calificaciones, ponderaciones y plazos. La versión queda en el historial con el motivo.</DialogDescription>
          </DialogHeader>
          <Field data-invalid={mostrar ? true : undefined}>
            <FieldLabel htmlFor={`${id}-motivo`}>Motivo de la reapertura</FieldLabel>
            <Textarea id={`${id}-motivo`} value={motivo} maxLength={MAX_MOTIVO} aria-required="true" aria-invalid={mostrar ? true : undefined} aria-describedby={`${id}-ayuda`} onChange={(e) => setMotivo(e.target.value)} />
            {mostrar ? <FieldError id={`${id}-ayuda`}>{mostrar}</FieldError> : <FieldDescription id={`${id}-ayuda`}>Obligatorio, de 3 a {MAX_MOTIVO} caracteres. Queda en el historial y en la auditoría.</FieldDescription>}
          </Field>
          <div aria-live="polite">
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" className="min-h-11" disabled={pendiente} />}>Cancelar</DialogClose>
            <Button type="submit" variant="destructive" className="min-h-11" disabled={pendiente}>
              {pendiente ? "Reabriendo…" : "Reabrir"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
