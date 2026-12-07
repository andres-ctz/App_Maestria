"use client"

import { ETIQUETA_ZONA } from "@/lib/config/region"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { CalendarClock, Loader2 } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { ToneBadge } from "@/components/status/status-badge"
import { aceptarOfertaAction, rechazarOfertaAction } from "@/lib/admisiones/actions"
import { fechaDiaLegible, type MiOfertaApi } from "@/lib/admisiones/tipos"

/** Ofertas de vacante pendientes del postulante (§7.4): puede aceptarlas o rechazarlas hasta su fecha límite. */
export function MisOfertas({ ofertas }: { ofertas: MiOfertaApi[] }) {
  const router = useRouter()
  const [pendiente, startTransition] = useTransition()
  const [confirmar, setConfirmar] = useState<{ oferta: MiOfertaApi; accion: "aceptar" | "rechazar" } | null>(null)
  const activas = ofertas.filter((o) => o.estado === "pendiente")
  if (activas.length === 0) return null

  function responder() {
    if (!confirmar) return
    const { oferta, accion } = confirmar
    setConfirmar(null)
    startTransition(async () => {
      let r: Awaited<ReturnType<typeof aceptarOfertaAction>>
      try {
        r = accion === "aceptar" ? await aceptarOfertaAction(oferta.id) : await rechazarOfertaAction(oferta.id)
      } catch {
        r = { ok: false, mensaje: "No se pudo conectar con el servidor. Inténtalo de nuevo." }
      }
      if (r.ok) {
        toast.success(accion === "aceptar" ? "Aceptaste la vacante: quedas admitido" : "Rechazaste la vacante")
        router.refresh()
      } else toast.error("No se completó la operación", { description: r.mensaje })
    })
  }

  return (
    <section aria-labelledby="titulo-ofertas" className="flex flex-col gap-3">
      <h2 id="titulo-ofertas" className="sr-only">
        Ofertas de vacante
      </h2>
      {activas.map((o) => (
        <Alert key={o.id}>
          <CalendarClock />
          <AlertTitle className="flex flex-wrap items-center gap-2">
            Tienes una vacante disponible en {o.convocatoria.nombre}
            <ToneBadge tone={o.puedeResponder ? "warning" : "neutral"}>{o.puedeResponder ? "Pendiente de respuesta" : "Plazo vencido"}</ToneBadge>
          </AlertTitle>
          <AlertDescription className="flex flex-col gap-3">
            <span>
              {o.convocatoria.programa.nombre}. {o.puedeResponder ? "Puedes responder hasta el" : "El plazo terminó el"}{" "}
              <strong className="tabular-nums">{fechaDiaLegible(o.fechaLimite)}</strong> ({ETIQUETA_ZONA}).
            </span>
            {o.puedeResponder && (
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" disabled={pendiente} onClick={() => setConfirmar({ oferta: o, accion: "aceptar" })}>
                  Aceptar vacante
                </Button>
                <Button size="sm" variant="outline" disabled={pendiente} onClick={() => setConfirmar({ oferta: o, accion: "rechazar" })}>
                  Rechazar vacante
                </Button>
                {pendiente && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Enviando tu respuesta" />}
              </div>
            )}
          </AlertDescription>
        </Alert>
      ))}

      <AlertDialog open={confirmar !== null} onOpenChange={(o) => !o && setConfirmar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmar?.accion === "aceptar" ? "¿Aceptar la vacante?" : "¿Rechazar la vacante?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmar?.accion === "aceptar"
                ? `Quedarás admitido en ${confirmar.oferta.convocatoria.nombre} y se te asignará el cupo.`
                : "Rechazar la vacante equivale a desistir: tu postulación pasará a «No admitida» y perderás tu lugar en la lista de espera. No se puede deshacer."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Volver</AlertDialogCancel>
            <Button variant={confirmar?.accion === "rechazar" ? "destructive" : "default"} onClick={responder}>
              {confirmar?.accion === "aceptar" ? "Aceptar vacante" : "Rechazar y desistir"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
