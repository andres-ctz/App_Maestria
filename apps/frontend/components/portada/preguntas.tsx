"use client"

import { useId, useState } from "react"
import { ChevronDown } from "lucide-react"
import type { Pregunta } from "@/lib/portada/contenido"
import { cn } from "@/lib/utils"

/** Acordeón de preguntas frecuentes: botones con aria-expanded; el panel se abre con una transición de altura por rejilla. */
export function Preguntas({ preguntas }: { preguntas: Pregunta[] }) {
  const base = useId()
  const [abierta, setAbierta] = useState<number | null>(0)

  return (
    <ul className="flex flex-col gap-3">
      {preguntas.map((p, i) => {
        const abierto = abierta === i
        return (
          <li key={p.pregunta} className="esmerilado overflow-hidden rounded-tarjeta">
            <h3>
              <button
                type="button"
                id={`${base}-b${i}`}
                aria-expanded={abierto}
                aria-controls={`${base}-p${i}`}
                onClick={() => setAbierta(abierto ? null : i)}
                className="flex min-h-14 w-full items-center justify-between gap-4 px-5 py-3 text-left text-base font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <span className="text-balance">{p.pregunta}</span>
                <ChevronDown className={cn("size-5 shrink-0 text-muted-foreground transition-transform duration-200 sin-movimiento:transition-none", abierto && "rotate-180")} aria-hidden="true" />
              </button>
            </h3>
            <div
              id={`${base}-p${i}`}
              role="region"
              aria-labelledby={`${base}-b${i}`}
              className={cn("grid transition-[grid-template-rows] duration-250 ease-out sin-movimiento:transition-none", abierto ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}
            >
              <div className="overflow-hidden">
                <p className="max-w-prose px-5 pb-5 text-base text-pretty text-muted-foreground">{p.respuesta}</p>
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
