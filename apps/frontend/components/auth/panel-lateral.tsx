import { BadgeCheck, FileUp, ListChecks } from "lucide-react"
import { CartaComprobanteEjemplo, CartaConvocatoria, CartaPostulacionEjemplo, CartaVacia } from "@/components/portada/hero"
import type { ConvocatoriaPublica } from "@/lib/convocatorias/tipos"
import { cn } from "@/lib/utils"

const posiciones = [
  "left-0 top-0 w-[78%] portada-carta-a z-10",
  "right-0 top-[31%] w-[74%] portada-carta-b z-20 [@media(max-height:900px)]:top-[47%]",
  "left-[6%] bottom-0 w-[68%] portada-carta-c z-30 [@media(max-height:900px)]:hidden",
]

const puntos = [
  { icono: ListChecks, texto: "Sigue cada paso de tu postulación" },
  { icono: FileUp, texto: "Sube tus documentos en línea" },
  { icono: BadgeCheck, texto: "Comprobantes que se pueden verificar" },
]

/**
 * Columna izquierda del acceso: titular, frase, abanico de tarjetas de vidrio con las convocatorias reales (o ejemplos
 * marcados) y tres razones breves. En pantallas pequeñas solo queda el titular.
 */
export function PanelLateral({ vigentes, hoy }: { vigentes: ConvocatoriaPublica[]; hoy: string }) {
  const reales = vigentes.slice(0, 2)
  const cartas: React.ReactNode[] = [
    ...reales.map((c) => <CartaConvocatoria key={c.id} c={c} hoy={hoy} />),
    ...(reales.length === 0 ? [<CartaVacia key="vacia" />] : []),
    <CartaPostulacionEjemplo key="post" />,
    <CartaComprobanteEjemplo key="comp" />,
  ].slice(0, 3)

  return (
    <div className="flex min-w-0 flex-col gap-5 lg:gap-7">
      <p className="acceso-entra font-display text-[1.75rem] leading-[1.12] font-semibold tracking-tight text-balance min-[400px]:text-[2rem] lg:text-4xl lg:leading-[1.1] xl:text-[2.75rem]">
        Prepárate para tu maestría.
      </p>
      <p className="acceso-entra hidden max-w-md text-lg text-muted-foreground text-pretty md:block" style={{ "--retraso": "80ms" } as React.CSSProperties}>
        Postula, entrega tus documentos y sigue tu proceso en un solo lugar.
      </p>

      <ul aria-label="Convocatorias destacadas" className="acceso-entra relative mt-2 hidden h-[28rem] w-full max-w-md lg:block [@media(max-height:900px)]:h-[19rem]" style={{ "--retraso": "160ms" } as React.CSSProperties}>
        {cartas.map((contenido, i) => (
          <li key={i} className={cn("vidrio absolute flex flex-col gap-2.5 rounded-capa p-4 will-change-transform [&_.font-display.cifras]:text-4xl", posiciones[i])}>
            {contenido}
          </li>
        ))}
      </ul>

      <ul className="acceso-entra hidden flex-col gap-2.5 lg:flex" style={{ "--retraso": "240ms" } as React.CSSProperties}>
        {puntos.map(({ icono: Icono, texto }) => (
          <li key={texto} className="flex items-center gap-3 text-sm text-muted-foreground">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Icono className="size-4" aria-hidden="true" />
            </span>
            {texto}
          </li>
        ))}
      </ul>
    </div>
  )
}
