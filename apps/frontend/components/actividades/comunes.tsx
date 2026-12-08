"use client"

import { useRef, useState } from "react"
import { Download, Mail } from "lucide-react"
import { Field, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ToneBadge } from "@/components/status/status-badge"
import {
  etiquetaDisponibilidad,
  etiquetaEstadoEntrega,
  nombrePersona,
  tamanoLegible,
  type ArchivoApi,
  type DisponibilidadApi,
  type EstadoEntregaApi,
  type PersonaApi,
} from "@/lib/actividades/tipos"

/** Estados con texto y color: el estado nunca se comunica solo con el color. */
export function DisponibilidadBadge({ disponibilidad }: { disponibilidad: DisponibilidadApi }) {
  const tono = { borrador: "neutral", programada: "info", abierta: "success", cerrada: "neutral" } as const
  return <ToneBadge tone={tono[disponibilidad]}>{etiquetaDisponibilidad[disponibilidad]}</ToneBadge>
}

export function EstadoEntregaBadge({ estado }: { estado: EstadoEntregaApi }) {
  const tono = { pendiente: "warning", entregada: "success", vencida: "danger" } as const
  return <ToneBadge tone={tono[estado]}>{etiquetaEstadoEntrega[estado]}</ToneBadge>
}

/** Texto escrito por una persona: conserva saltos de línea y se muestra como texto plano (nunca como HTML). */
export function TextoLargo({ children, className = "" }: { children: string; className?: string }) {
  return <p className={`text-sm break-words whitespace-pre-wrap ${className}`}>{children}</p>
}

const claseEnlace =
  "inline-flex min-w-0 items-center gap-1.5 rounded-sm text-sm font-medium break-all text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

/** Archivos con enlace de descarga (route handler propio; siempre como adjunto). */
export function ListaArchivos({ archivos, urlDe, etiqueta }: { archivos: ArchivoApi[]; urlDe: (a: ArchivoApi) => string; etiqueta: string }) {
  if (archivos.length === 0) return <p className="text-xs text-muted-foreground">Sin archivos.</p>
  return (
    <ul aria-label={etiqueta} className="flex flex-col divide-y rounded-md border">
      {archivos.map((a) => (
        <li key={a.archivoId} className="flex flex-col gap-0.5 p-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <a href={urlDe(a)} className={claseEnlace} aria-label={`Descargar ${a.nombre}`}>
            <Download className="size-3.5 shrink-0" aria-hidden />
            {a.nombre}
          </a>
          <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            {a.formato.toUpperCase()} · {tamanoLegible(a.tamano)}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function CorreoEnlace({ correo }: { correo: string }) {
  return (
    <a href={`mailto:${correo}`} className="flex w-fit max-w-full items-center gap-1.5 rounded-sm text-xs break-all text-muted-foreground underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
      <Mail className="size-3.5 shrink-0" aria-hidden />
      {correo}
    </a>
  )
}

export function ListaPersonas({ personas, etiqueta }: { personas: PersonaApi[]; etiqueta: string }) {
  if (personas.length === 0) return null
  return (
    <ul aria-label={etiqueta} className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
      {personas.map((p) => (
        <li key={p.correo} className="break-words">
          {nombrePersona(p)}
        </li>
      ))}
    </ul>
  )
}

export function CampoSelect({ id, etiqueta, items, valor, setValor, placeholder, disabled, triggerId, ...ariaCampo }: { triggerId?: string; "aria-invalid"?: boolean; "aria-describedby"?: string; id: string; etiqueta: string; items: { value: string; label: string }[]; valor: string; setValor: (v: string) => void; placeholder: string; disabled?: boolean }) {
  return (
    <Field>
      <FieldLabel id={`${id}-etiqueta`}>{etiqueta}</FieldLabel>
      <Select items={items} value={valor || null} disabled={disabled} onValueChange={(v) => setValor((v as string | null) ?? "")}>
        <SelectTrigger id={triggerId} className="w-full" aria-labelledby={`${id}-etiqueta`} {...ariaCampo}>
          <SelectValue placeholder={placeholder} />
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
  )
}

/**
 * Diálogos de una pantalla: `ultimo` conserva el contenido durante la animación de cierre, `n` reinicia el formulario en cada
 * apertura y el foco vuelve al botón que abrió el diálogo (o al encabezado si ese botón ya no existe).
 */
export function useDialogos<T>() {
  const [abierto, setAbierto] = useState(false)
  const [ultimo, setUltimo] = useState<{ d: T; n: number } | null>(null)
  const apertura = useRef<HTMLElement | null>(null)
  const encabezado = useRef<HTMLHeadingElement>(null)
  const volverAlEncabezado = useRef(false)
  const enfocarFinal = () => {
    const destino = !volverAlEncabezado.current && apertura.current?.isConnected ? apertura.current : encabezado.current
    volverAlEncabezado.current = false
    return destino
  }
  const abrir = (d: T) => (e: React.MouseEvent<HTMLElement>) => {
    apertura.current = e.currentTarget
    setUltimo((u) => ({ d, n: (u?.n ?? 0) + 1 }))
    setAbierto(true)
  }
  const cerrar = (huboCambio = false) => {
    volverAlEncabezado.current = huboCambio
    setAbierto(false)
  }
  return { abierto, ultimo, d: ultimo?.d ?? null, abrir, cerrar, enfocarFinal, encabezado }
}
