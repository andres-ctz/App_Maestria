import type { ReactNode } from "react"

/** Panel esmerilado único de la bandeja «Por revisar»: sus filas se separan con divisores. */
export function PanelPorRevisar({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <ul aria-label={etiqueta} className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-tarjeta esmerilado">
      {children}
    </ul>
  )
}

/** Fila compacta: título y detalle a la izquierda, pastillas a la derecha. */
export function FilaPorRevisar({ titulo, linea2, pastillas }: { titulo: ReactNode; linea2: ReactNode; pastillas: ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col gap-1.5 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        {titulo}
        <span className="text-xs break-words text-muted-foreground tabular-nums">{linea2}</span>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">{pastillas}</div>
    </li>
  )
}
