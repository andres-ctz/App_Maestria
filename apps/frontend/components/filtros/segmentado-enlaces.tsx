"use client"

import Link from "next/link"
import { ContenedorGota } from "@/components/ui/gota"
import { cn } from "@/lib/utils"

export type OpcionSegmentada = { href: string; etiqueta: string; activa: boolean }

/**
 * Filtro o pestañas segmentadas cuya selección vive en la URL: enlaces reales (`aria-current="page"`)
 * con la gota del mundo Mercurio líquido. Para pocas opciones excluyentes.
 */
export function SegmentadoEnlaces({ etiqueta, opciones, className }: { etiqueta: string; opciones: OpcionSegmentada[]; className?: string }) {
  return (
    <nav aria-label={etiqueta} className={cn("max-w-full overflow-x-auto rounded-full", className)}>
      <ContenedorGota className="flex w-fit items-center rounded-full bg-foreground/[0.06] p-[3px]">
        {opciones.map((o) => (
          <Link
            key={o.href}
            href={o.href}
            aria-current={o.activa ? "page" : undefined}
            className="relative inline-flex h-9 shrink-0 items-center justify-center rounded-full px-4 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-[current=page]:text-primary-foreground aria-[current=page]:hover:text-primary-foreground"
          >
            {o.etiqueta}
          </Link>
        ))}
      </ContenedorGota>
    </nav>
  )
}
