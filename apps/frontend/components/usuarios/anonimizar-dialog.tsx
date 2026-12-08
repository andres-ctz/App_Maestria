"use client"

import { useEffect, useState, useTransition } from "react"
import { toast } from "sonner"
import { AlertTriangle, ShieldAlert } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { anonimizarUsuarioAction, diagnosticarAnonimizacionAction } from "@/lib/usuarios/actions"
import {
  CLAVES_BORRADO,
  CLAVES_CONSERVA,
  confirmacionCoincide,
  ETIQUETA_BORRADO,
  ETIQUETA_CONSERVA,
  MOTIVO_MAX,
  type DiagnosticoAnonimizacion,
} from "@/lib/usuarios/anonimizacion"
import type { CuentaAdmin } from "@/lib/usuarios/api"

type Consulta = { id: string; ok: true; datos: DiagnosticoAnonimizacion } | { id: string; ok: false; mensaje: string }

/**
 * Pedido de eliminación de datos personales (D-411). Primero consulta qué se haría y qué lo impide (sin modificar nada); solo si
 * está permitido pide el motivo y que se escriba la identificación de la persona. La anonimización no se puede deshacer.
 */
export function AnonimizarDialog({ cuenta, onClose }: { cuenta: CuentaAdmin | null; onClose: () => void }) {
  const [consulta, setConsulta] = useState<Consulta | null>(null)
  const [motivo, setMotivo] = useState("")
  const [confirmacion, setConfirmacion] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [guardando, startGuardado] = useTransition()
  const id = cuenta?.id ?? null

  useEffect(() => {
    if (!id) return
    let activo = true
    setMotivo("")
    setConfirmacion("")
    setError(null)
    diagnosticarAnonimizacionAction(id)
      .then((r) => activo && setConsulta({ id, ...r }))
      .catch(() => activo && setConsulta({ id, ok: false, mensaje: "No se pudo consultar. Inténtalo de nuevo." }))
    return () => {
      activo = false
      setConsulta(null)
    }
  }, [id])

  const listo = consulta !== null && consulta.id === id ? consulta : null
  const diag = listo?.ok ? listo.datos : null
  const puedeConfirmar = Boolean(diag?.permitido && motivo.trim() !== "" && confirmacionCoincide(confirmacion, diag.usuario.numeroIdentificacion))

  function confirmar() {
    if (!cuenta || !diag) return
    setError(null)
    startGuardado(async () => {
      const r = await anonimizarUsuarioAction(cuenta.id, motivo, confirmacion)
      if (r.ok) {
        toast.success("Cuenta anonimizada", { description: "Los datos personales se borraron. Las notas y el expediente se conservan." })
        onClose()
      } else {
        setError(r.mensaje)
        toast.error("No se anonimizó la cuenta", { description: r.mensaje })
      }
    })
  }

  return (
    <Dialog open={Boolean(cuenta)} onOpenChange={(o) => !o && !guardando && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Anonimizar por pedido</DialogTitle>
          <DialogDescription>{cuenta ? `${cuenta.nombres} ${cuenta.apellidos} · ${cuenta.correo}` : ""}</DialogDescription>
        </DialogHeader>

        <div role="status" aria-live="polite">
          {cuenta && !listo && <p className="text-sm text-muted-foreground">Consultando qué se borraría y qué lo impide…</p>}
        </div>

        {listo && !listo.ok && (
          <Alert variant="destructive" role="alert">
            <AlertTriangle />
            <AlertTitle>No se pudo consultar</AlertTitle>
            <AlertDescription>{listo.mensaje}</AlertDescription>
          </Alert>
        )}

        {diag && (
          <div className="flex flex-col gap-4 text-sm">
            {diag.impedimentos.length > 0 && (
              <Alert variant="destructive" role="alert">
                <ShieldAlert />
                <AlertTitle>No se puede anonimizar esta cuenta</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc pl-4">
                    {diag.impedimentos.map((i) => (
                      <li key={i.codigo}>{i.mensaje}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}

            <section aria-labelledby="anon-borra" className="flex flex-col gap-1">
              <h3 id="anon-borra" className="font-medium">
                Se borra o se anonimiza
              </h3>
              <p className="text-muted-foreground">El nombre, el correo, la identificación y el teléfono pasan a ser «Persona anonimizada»; la cuenta queda inactiva y sin contraseña.</p>
              <ul className="list-disc pl-5">
                {CLAVES_BORRADO.map((k) => (
                  <li key={k}>
                    {ETIQUETA_BORRADO[k]}: <span className="tabular-nums font-medium">{diag.seBorrara[k]}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="anon-conserva" className="flex flex-col gap-1">
              <h3 id="anon-conserva" className="font-medium">
                Se conserva
              </h3>
              <ul className="list-disc pl-5">
                {CLAVES_CONSERVA.map((k) => (
                  <li key={k}>
                    {ETIQUETA_CONSERVA[k]}: <span className="tabular-nums font-medium">{diag.seConserva[k]}</span>
                  </li>
                ))}
              </ul>
            </section>

            {diag.limites.length > 0 && (
              <section aria-labelledby="anon-limites" className="flex flex-col gap-1">
                <h3 id="anon-limites" className="font-medium">
                  Lo que la anonimización no alcanza
                </h3>
                <ul className="list-disc pl-5 text-muted-foreground">
                  {diag.limites.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </section>
            )}

            {diag.permitido && (
              <>
                <Alert variant="destructive">
                  <AlertTriangle />
                  <AlertTitle>No se puede deshacer</AlertTitle>
                  <AlertDescription>Los datos personales se borran de forma definitiva y la cuenta no se podrá reactivar. Queda un registro en la auditoría con el motivo.</AlertDescription>
                </Alert>
                <Field>
                  <FieldLabel htmlFor="anon-motivo">Motivo del pedido</FieldLabel>
                  <Textarea id="anon-motivo" value={motivo} maxLength={MOTIVO_MAX} disabled={guardando} onChange={(e) => setMotivo(e.target.value)} placeholder="Por ejemplo, la persona pidió eliminar sus datos por correo" />
                  <FieldDescription>Obligatorio, hasta {MOTIVO_MAX} caracteres. Queda en la auditoría.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="anon-confirmacion">
                    Para confirmar, escribe la identificación: <span className="font-mono">{diag.usuario.numeroIdentificacion}</span>
                  </FieldLabel>
                  <Input id="anon-confirmacion" className="min-h-11" autoComplete="off" value={confirmacion} disabled={guardando} onChange={(e) => setConfirmacion(e.target.value)} aria-describedby="anon-confirmacion-ayuda" />
                  <FieldDescription id="anon-confirmacion-ayuda">No distingue mayúsculas de minúsculas.</FieldDescription>
                </Field>
              </>
            )}

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          <DialogClose render={<Button variant="outline" className="min-h-11" disabled={guardando} />}>{diag?.permitido ? "Cancelar" : "Cerrar"}</DialogClose>
          {diag?.permitido && (
            <Button variant="destructive" className="min-h-11" onClick={confirmar} disabled={!puedeConfirmar || guardando}>
              {guardando ? "Anonimizando…" : "Anonimizar la cuenta"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
