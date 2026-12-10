import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { DatosSiguiente } from "@/components/siguiente/logica"

/** «Lo siguiente»: la única capa de vidrio claro de la pantalla. Sin datos, no se muestra. */
export function BandaSiguiente({ datos }: { datos: DatosSiguiente | null }) {
  if (!datos) return null
  const { plazo, tarea, accion } = datos
  return (
    <section
      aria-label="Lo siguiente"
      className={cn(
        "vidrio grid min-w-0 items-center gap-x-7 gap-y-4 rounded-capa p-5 md:px-7 md:py-6",
        plazo ? "min-[360px]:grid-cols-[auto_minmax(0,1fr)] md:grid-cols-[auto_minmax(0,1fr)_auto]" : "md:grid-cols-[minmax(0,1fr)_auto]",
      )}
    >
      {plazo && (
        <div className="flex min-w-0 flex-col">
          <span className="font-display text-primary text-[2.5rem] leading-none font-medium tabular-nums min-[420px]:text-[2.75rem] md:text-[4rem]">{plazo.valor}</span>
          <span className="mt-2 max-w-32 text-[11px] leading-tight font-medium tracking-wide text-muted-foreground uppercase md:max-w-40">{plazo.unidad}</span>
        </div>
      )}
      <h2 className="min-w-0 text-base leading-snug font-medium text-balance md:text-xl">{tarea}</h2>
      <Button className={cn("min-h-11 w-full md:w-auto", plazo && "min-[360px]:col-span-2 md:col-span-1")} render={<Link href={accion.href} />}>
        {accion.etiqueta}
        <ArrowRight data-icon="inline-end" />
      </Button>
    </section>
  )
}
