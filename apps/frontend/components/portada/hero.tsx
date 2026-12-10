import Link from "next/link"
import { ArrowRight, BadgeCheck, CalendarClock, Megaphone, Users } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ToneBadge } from "@/components/status/status-badge"
import { plazoDe, tonoEstadoPublico } from "@/lib/convocatorias/plazo"
import { etiquetaEstadoPublico, type ConvocatoriaPublica } from "@/lib/convocatorias/tipos"
import { portadaHero } from "@/lib/portada/contenido"
import { cn } from "@/lib/utils"

const posiciones = [
  "left-0 top-0 w-[82%] sm:w-[74%] portada-carta-a z-10",
  "right-0 top-[37%] w-[80%] sm:w-[70%] portada-carta-b z-20",
  "left-[4%] bottom-0 w-[74%] sm:w-[64%] portada-carta-c z-30",
]

export function CartaConvocatoria({ c, hoy }: { c: ConvocatoriaPublica; hoy: string }) {
  const plazo = plazoDe(c, hoy)
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <ToneBadge tone={tonoEstadoPublico[c.estado]}>{etiquetaEstadoPublico[c.estado]}</ToneBadge>
        <span className="flex shrink-0 items-center gap-1.5 text-sm whitespace-nowrap text-muted-foreground cifras">
          <Users className="size-4" aria-hidden="true" />
          {c.cupos} cupos
        </span>
      </div>
      <div className="flex items-baseline gap-3">
        {plazo.numero !== null && <span className="font-display text-5xl leading-none font-semibold cifras sm:text-6xl">{plazo.numero}</span>}
        <span className={plazo.numero === null ? "font-display text-xl leading-tight font-semibold" : "text-sm leading-tight text-muted-foreground"}>{plazo.texto}</span>
      </div>
      <div className="min-w-0">
        <p className="truncate text-base font-semibold">{c.programa.nombre}</p>
        <p className="truncate text-sm text-muted-foreground">{c.programa.facultad.nombre}</p>
      </div>
    </>
  )
}

export function CartaPostulacionEjemplo() {
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <ToneBadge tone="agua">En revisión</ToneBadge>
        <Badge variant="outline">Ejemplo</Badge>
      </div>
      <p className="text-base font-semibold">Así ves tu postulación</p>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: 7 }).map((_, i) => (
          <span key={i} className={cn("h-1.5 flex-1 rounded-full", i < 4 ? "bg-primary" : "bg-foreground/15")} />
        ))}
      </div>
      <p className="text-sm text-muted-foreground">Paso 4 de 7: revisión de documentos</p>
    </>
  )
}

export function CartaComprobanteEjemplo() {
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <ToneBadge tone="success">Válido</ToneBadge>
        <Badge variant="outline">Ejemplo</Badge>
      </div>
      <p className="flex items-center gap-2 text-base font-semibold">
        <BadgeCheck className="size-5 text-success" aria-hidden="true" />
        Comprobante verificable
      </p>
      <p className="font-mono text-sm tracking-wider text-muted-foreground">ABCD-EFGH-JKMN-PQRS</p>
    </>
  )
}

export function CartaVacia() {
  return (
    <>
      <div className="flex items-center gap-2">
        <Megaphone className="size-5 text-primary" aria-hidden="true" />
        <p className="text-base font-semibold">Próximas convocatorias</p>
      </div>
      <p className="text-sm text-muted-foreground">Cuando se publique una convocatoria, aquí verás cuántos días faltan para su cierre.</p>
    </>
  )
}

/** Primer plano: titular, acciones y una pila de tarjetas de vidrio con las convocatorias abiertas reales. */
export function Hero({ vigentes, hoy }: { vigentes: ConvocatoriaPublica[]; hoy: string }) {
  const reales = vigentes.slice(0, 2)
  const cartas: React.ReactNode[] = [
    ...reales.map((c) => <CartaConvocatoria key={c.id} c={c} hoy={hoy} />),
    ...(reales.length === 0 ? [<CartaVacia key="vacia" />] : []),
    <CartaPostulacionEjemplo key="post" />,
    <CartaComprobanteEjemplo key="comp" />,
  ].slice(0, 3)

  return (
    <section id="inicio" aria-labelledby="titulo-portada" className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-4 pt-28 pb-12 md:px-8 md:pt-36 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-8 lg:pt-40 lg:pb-20">
      <div className="flex flex-col gap-7">
        <h1 id="titulo-portada" className="font-display text-[1.75rem] leading-[1.12] font-semibold tracking-tight text-balance min-[400px]:text-4xl sm:text-5xl lg:text-[3.5rem] xl:text-6xl">
          {portadaHero.titular}
        </h1>
        <p className="max-w-xl text-lg text-pretty text-muted-foreground md:text-xl">{portadaHero.frase}</p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button size="lg" className="h-12 px-6 text-base" render={<a href="#convocatorias" />}>
            Ver convocatorias
            <ArrowRight data-icon="inline-end" />
          </Button>
          <Button size="lg" variant="outline" className="h-12 px-6 text-base" render={<a href="#como-postular" />}>
            Cómo postular
          </Button>
        </div>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CalendarClock className="size-4 shrink-0 text-primary" aria-hidden="true" />
          Fechas, cupos y requisitos publicados antes de que crees tu cuenta.
          <Link href="/catalogo" className="font-medium text-primary underline-offset-4 hover:underline max-sm:hidden">
            Ver el catálogo
          </Link>
        </p>
      </div>

      <ul aria-label="Convocatorias destacadas" className="relative mx-auto h-[30rem] w-full max-w-md sm:h-[34rem] lg:max-w-none">
        {cartas.map((contenido, i) => (
          <li key={i} className={cn("vidrio absolute flex flex-col gap-3 rounded-capa p-5 will-change-transform", posiciones[i])}>
            {contenido}
          </li>
        ))}
      </ul>
    </section>
  )
}
