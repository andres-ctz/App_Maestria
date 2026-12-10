"use client"

import { useState, useTransition } from "react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { guardarPreferenciasAction } from "@/lib/notificaciones/actions"
import {
  agruparPreferencias,
  clavePreferencia,
  CANALES,
  CATEGORIA_SIN_INTERRUPTOR,
  cuerpoPreferencias,
  etiquetaCanal,
  MOTIVO_INSTITUCION,
  MOTIVO_RECORDATORIOS,
  MOTIVO_SIN_INTERRUPTOR,
  nombreInterruptor,
  preferenciaEditable,
  type PreferenciaApi,
} from "@/lib/notificaciones/tipos"

const valoresIniciales = (lista: PreferenciaApi[]) => Object.fromEntries(lista.map((p) => [clavePreferencia(p.categoria, p.canal), p.activo]))

/**
 * Preferencias de la persona (§14.4): categoría × canal. Se guardan con un botón, no al mover cada interruptor.
 * Lo desactivado por la institución y los recordatorios no se pueden editar y dicen el motivo en texto.
 */
export function PreferenciasNotificaciones({ preferencias }: { preferencias: PreferenciaApi[] }) {
  const [lista, setLista] = useState(preferencias)
  const [valores, setValores] = useState<Record<string, boolean>>(() => valoresIniciales(preferencias))
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null)
  const [pendiente, iniciar] = useTransition()
  const filas = agruparPreferencias(lista)
  const cambiado = lista.some((p) => preferenciaEditable(p) && valores[clavePreferencia(p.categoria, p.canal)] !== p.activo)

  function guardar() {
    setMensaje(null)
    iniciar(async () => {
      const r = await guardarPreferenciasAction(cuerpoPreferencias(lista, valores).preferencias)
      if (r.ok) {
        setLista(r.datos)
        setValores(valoresIniciales(r.datos))
        setMensaje({ ok: true, texto: "Preferencias guardadas." })
      } else setMensaje({ ok: false, texto: r.mensaje })
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground text-pretty">
        Elige por qué canal quieres recibir cada tipo de aviso. Si la institución desactiva una categoría, no puedes activarla. Los avisos que ya recibiste se conservan.
      </p>

      <div className="rounded-tarjeta esmerilado">
        <div className="hidden grid-cols-[1fr_9rem_9rem] gap-4 border-b bg-muted/50 px-4 py-2 text-sm font-medium md:grid" aria-hidden="true">
          <span>Categoría</span>
          {CANALES.map((c) => (
            <span key={c}>{etiquetaCanal[c]}</span>
          ))}
        </div>
        <ul className="divide-y">
          {filas.map((f) => (
            <li key={f.categoria} className="flex flex-col gap-2 px-4 py-3 md:grid md:grid-cols-[1fr_9rem_9rem] md:items-start md:gap-4">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">{f.etiqueta}</span>
                {f.pendienteDefinicion && <span className="text-xs text-muted-foreground">{MOTIVO_RECORDATORIOS}</span>}
              </div>
              {f.categoria === CATEGORIA_SIN_INTERRUPTOR ? (
                <p className="text-sm text-muted-foreground md:col-span-2">{MOTIVO_SIN_INTERRUPTOR}</p>
              ) : (
                <>
                  {CANALES.map((canal) => {
                    const p = f.canales[canal]
                    if (!p) return <span key={canal} />
                    const editable = preferenciaEditable(p)
                    const activo = valores[clavePreferencia(p.categoria, p.canal)] ?? p.activo
                    return (
                      <label key={canal} className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                        <Switch
                          aria-label={nombreInterruptor(p.etiqueta, canal)}
                          checked={editable ? activo : false}
                          disabled={!editable || pendiente}
                          onCheckedChange={(v) => setValores((a) => ({ ...a, [clavePreferencia(p.categoria, p.canal)]: v }))}
                        />
                        <span className="text-sm">
                          <span className="md:sr-only">{etiquetaCanal[canal]}: </span>
                          {editable ? (activo ? "Activada" : "Desactivada") : p.pendienteDefinicion ? "No disponible" : "No editable"}
                        </span>
                        {!editable && !p.pendienteDefinicion && !p.activoInstitucion && <span className="basis-full text-xs text-muted-foreground">{MOTIVO_INSTITUCION}</span>}
                      </label>
                    )
                  })}
                </>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button className="min-h-11" disabled={!cambiado || pendiente} onClick={guardar}>
          {pendiente ? "Guardando…" : "Guardar preferencias"}
        </Button>
      </div>
      <div aria-live="polite" role="status">
        {mensaje && (
          <Alert variant={mensaje.ok ? "default" : "destructive"}>
            <AlertDescription>{mensaje.texto}</AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  )
}
