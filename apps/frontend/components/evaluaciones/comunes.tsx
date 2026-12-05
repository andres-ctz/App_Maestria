"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Card, CardContent } from "@/components/ui/card"
import { ToneBadge } from "@/components/status/status-badge"
import { DisponibilidadBadge } from "@/components/actividades/comunes"
import {
  etiquetaNavegacion,
  etiquetaTipo,
  textoDuracion,
  textoPuntos,
  type IntentoResumenTutorApi,
  type OrigenFinApi,
  type ResumenEvaluacionApi,
  type TipoPreguntaApi,
} from "@/lib/evaluaciones/tipos"

export const claseEnlace = "rounded-sm underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:underline focus-visible:outline-none"

/** Error del formulario con id: los campos con problema lo enlazan con `aria-describedby` y llevan `aria-invalid`. */
export function ErrorFormulario({ id, mensaje }: { id: string; mensaje: string | null }) {
  if (!mensaje) return null
  return (
    <Alert variant="destructive" role="alert" id={id}>
      <AlertDescription>{mensaje}</AlertDescription>
    </Alert>
  )
}

export function TipoBadge({ tipo }: { tipo: TipoPreguntaApi }) {
  return <ToneBadge tone="neutral">{etiquetaTipo[tipo]}</ToneBadge>
}

/** Casilla nativa con su etiqueta: se anuncia bien en lectores de pantalla y no depende de colores nuevos. */
export function Casilla({ id, etiqueta, nombre, ayuda, marcada, onChange, disabled, tactil }: { tactil?: boolean; id: string; etiqueta: string; nombre?: string; ayuda?: string; marcada: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-start gap-2">
      <input id={id} type="checkbox" checked={marcada} disabled={disabled} aria-label={nombre} aria-describedby={ayuda ? `${id}-ayuda` : undefined} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={id} className={tactil ? "flex min-h-11 items-center text-sm leading-snug font-medium break-words sm:min-h-0" : "text-sm leading-snug font-medium break-words"}>
          {etiqueta}
        </label>
        {ayuda && (
          <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
            {ayuda}
          </p>
        )}
      </div>
    </div>
  )
}

/** Estado de un intento para el tutor: un intento «en curso» con el límite ya pasado NO se muestra en curso (D-207). */
export function EstadoIntentoBadge({ intento }: { intento: Pick<IntentoResumenTutorApi, "estado" | "vencido"> }) {
  if (intento.estado === "finalizado") return <ToneBadge tone="success">Finalizado</ToneBadge>
  if (intento.vencido) return <ToneBadge tone="warning">Vencido, por cerrarse</ToneBadge>
  return <ToneBadge tone="info">En curso</ToneBadge>
}

export function OrigenFinTexto({ origen, etiquetas }: { origen: OrigenFinApi | null; etiquetas: Record<OrigenFinApi, string> }) {
  return origen ? <span>{etiquetas[origen]}</span> : null
}

/** Lista de evaluaciones de una asignatura. `base` es la ruta a la que se añade el id (cada rol usa la suya). */
export function ListaEvaluaciones({ evaluaciones, base }: { evaluaciones: ResumenEvaluacionApi[]; base: string }) {
  return (
    <ul className="flex flex-col gap-3">
      {evaluaciones.map((e) => (
        <li key={e.id}>
          <Card size="sm">
            <CardContent className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 text-sm font-medium break-words">
                  <Link href={`${base}/${encodeURIComponent(e.id)}`} className={claseEnlace}>
                    {e.titulo}
                  </Link>
                </h3>
                <DisponibilidadBadge disponibilidad={e.disponibilidad} />
                <ToneBadge tone="neutral">{etiquetaNavegacion[e.navegacion]}</ToneBadge>
              </div>
              <p className="text-xs break-words text-muted-foreground tabular-nums">
                Se publica el {e.fechaPublicacion.texto} · abre el {e.fechaApertura.texto} · cierra el {e.cierreVigente.texto}
              </p>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                <span>
                  Rindieron {e.rindieron} de {e.esperados}
                </span>
                <span>{textoDuracion(e.duracionMinutos)}</span>
                <span>
                  {e.intentosMaximos} {e.intentosMaximos === 1 ? "intento" : "intentos"}
                </span>
                <span>
                  {e.totalPreguntas} {e.totalPreguntas === 1 ? "pregunta" : "preguntas"} · {textoPuntos(e.puntosTotales)} pts
                </span>
              </p>
            </CardContent>
          </Card>
        </li>
      ))}
    </ul>
  )
}

const ERROR_RED = "No se pudo conectar con el servidor. Inténtalo de nuevo."

/** Ejecuta una acción de servidor dentro de un diálogo: error visible en el propio diálogo y, al terminar, cierra y refresca. */
export function useAccionEvaluacion(onCerrar: (huboCambio?: boolean) => void, despues?: (router: ReturnType<typeof useRouter>) => void) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  function ejecutar(accion: () => Promise<{ ok: true } | { ok: false; mensaje: string }>, exito: string) {
    setError(null)
    empezar(async () => {
      let r: { ok: true } | { ok: false; mensaje: string }
      try {
        r = await accion()
      } catch {
        r = { ok: false, mensaje: ERROR_RED }
      }
      if (r.ok) {
        toast.success(exito)
        onCerrar(true)
        if (despues) despues(router)
        else router.refresh()
      } else {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
      }
    })
  }
  return { error, setError, pendiente, ejecutar }
}
