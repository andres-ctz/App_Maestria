import { CifraAnimada } from "@/components/portada/cifra-animada"
import { Revelar } from "@/components/portada/revelar"
import type { ResumenCatalogo } from "@/lib/portada/resumen"

const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios)

/** Cifras reales del catálogo; no se muestra si el catálogo está vacío (no se inventan números). */
export function FranjaCifras({ resumen }: { resumen: ResumenCatalogo }) {
  const cifras = [
    { valor: resumen.abiertas, etiqueta: plural(resumen.abiertas, "convocatoria abierta", "convocatorias abiertas") },
    { valor: resumen.cupos, etiqueta: plural(resumen.cupos, "cupo disponible", "cupos disponibles") },
    { valor: resumen.programas, etiqueta: plural(resumen.programas, "programa", "programas") },
    { valor: resumen.facultades, etiqueta: plural(resumen.facultades, "facultad", "facultades") },
  ]
  return (
    <section aria-label="La oferta en cifras" className="mx-auto w-full max-w-6xl px-4 md:px-8">
      <Revelar>
        <dl className="esmerilado grid grid-cols-2 gap-px overflow-hidden rounded-capa bg-border md:grid-cols-4">
          {cifras.map((c) => (
            <div key={c.etiqueta} className="flex flex-col gap-1.5 bg-(--superficie-esmerilada) p-5 md:px-7 md:py-6 sin-transparencia:bg-(--superficie-opaca)">
              <dd className="order-1 font-display text-4xl leading-none font-semibold cifras md:text-5xl">
                <CifraAnimada valor={c.valor} />
              </dd>
              <dt className="order-2 text-sm text-muted-foreground">{c.etiqueta}</dt>
            </div>
          ))}
        </dl>
      </Revelar>
    </section>
  )
}
