"use client"

import { useState, useTransition } from "react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { guardarConfiguracionAction } from "@/lib/notificaciones/actions"
import { CATEGORIA_SIN_INTERRUPTOR, MOTIVO_SIN_INTERRUPTOR, textoActualizacion, type ConfiguracionCategoriaApi } from "@/lib/notificaciones/tipos"

/** Configuración institucional por categoría (§14.3, §14.4, D-304). Guardar pide confirmación. */
export function ConfiguracionNotificaciones({ categorias }: { categorias: ConfiguracionCategoriaApi[] }) {
  const [lista, setLista] = useState(categorias)
  const [valores, setValores] = useState<Record<string, boolean>>(() => Object.fromEntries(categorias.map((c) => [c.categoria, c.activo])))
  const [confirmar, setConfirmar] = useState(false)
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null)
  const [pendiente, iniciar] = useTransition()
  const cambios = lista.filter((c) => valores[c.categoria] !== c.activo)
  const desactivadas = cambios.filter((c) => !valores[c.categoria])

  function guardar() {
    iniciar(async () => {
      const r = await guardarConfiguracionAction(cambios.map((c) => ({ categoria: c.categoria, activo: valores[c.categoria] })))
      setConfirmar(false)
      if (r.ok) {
        setLista(r.datos)
        setValores(Object.fromEntries(r.datos.map((c) => [c.categoria, c.activo])))
        setMensaje({ ok: true, texto: "Configuración guardada." })
      } else setMensaje({ ok: false, texto: r.mensaje })
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground text-pretty">
        Activa o desactiva cada categoría para toda la institución. Las personas solo pueden elegir canales dentro de las categorías activas.
      </p>
      <ul className="divide-y rounded-tarjeta esmerilado">
        {lista.map((c) => {
          const activo = valores[c.categoria] ?? c.activo
          return (
            <li key={c.categoria} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">{c.etiqueta}</span>
                <span className="text-xs text-muted-foreground">{textoActualizacion(c)}</span>
              </div>
              {c.categoria === CATEGORIA_SIN_INTERRUPTOR ? (
                <p className="text-sm text-muted-foreground sm:max-w-xs">{MOTIVO_SIN_INTERRUPTOR}</p>
              ) : (
                <label className="flex min-h-11 cursor-pointer items-center gap-3">
                  <Switch aria-label={`${c.etiqueta} — categoría`} checked={activo} disabled={pendiente} onCheckedChange={(v) => setValores((a) => ({ ...a, [c.categoria]: v }))} />
                  <span className="w-24 text-sm">{activo ? "Activa" : "Desactivada"}</span>
                </label>
              )}
            </li>
          )
        })}
      </ul>

      <div>
        <Button className="min-h-11" disabled={cambios.length === 0 || pendiente} onClick={() => setConfirmar(true)}>
          Guardar configuración
        </Button>
      </div>
      <div aria-live="polite" role="status">
        {mensaje && (
          <Alert variant={mensaje.ok ? "default" : "destructive"}>
            <AlertDescription>{mensaje.texto}</AlertDescription>
          </Alert>
        )}
      </div>

      <AlertDialog open={confirmar} onOpenChange={(o) => !o && !pendiente && setConfirmar(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Guardar la configuración?</AlertDialogTitle>
            <AlertDialogDescription>
              Se cambiarán {cambios.length} {cambios.length === 1 ? "categoría" : "categorías"}.
              {desactivadas.length > 0 && ` Desactivadas: ${desactivadas.map((c) => c.etiqueta).join(", ")}.`} Desactivar una categoría impide crear nuevas notificaciones de ese tipo, pero conserva las que ya existen.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pendiente}>Cancelar</AlertDialogCancel>
            <Button disabled={pendiente} onClick={guardar}>
              {pendiente ? "Guardando…" : "Confirmar y guardar"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
