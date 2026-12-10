import { BarChart3, Compass, GraduationCap, Laptop2, MapPin, UsersRound } from "lucide-react"
import { Carrusel } from "@/components/portada/carrusel"
import { Revelar } from "@/components/portada/revelar"
import { Badge } from "@/components/ui/badge"
import { presentacionInstitucion, valores, type IconoValor } from "@/lib/portada/contenido"
import type { ProgramaPortada } from "@/lib/portada/resumen"

const iconos: Record<IconoValor, typeof Compass> = { tutoria: UsersRound, hibrida: Laptop2, seguimiento: BarChart3 }

/** Presentación de la institución (texto de muestra), tres valores y el carrusel de programas. */
export function Institucion({ nombre, programas }: { nombre: string; programas: ProgramaPortada[] }) {
  const presentacion = presentacionInstitucion(nombre)
  const [principal, ...otros] = valores
  const IconoPrincipal = iconos[principal.icono]
  const muestra = programas.some((p) => !p.real)

  return (
    <section id="institucion" aria-labelledby="titulo-institucion" className="mx-auto flex w-full max-w-6xl flex-col gap-16 px-4 py-20 md:px-8 md:py-28">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
        <Revelar className="flex flex-col gap-5">
          <h2 id="titulo-institucion" className="max-w-xl text-3xl leading-tight font-semibold tracking-tight text-balance md:text-4xl">
            {presentacion.titulo}
          </h2>
          {presentacion.parrafos.map((p) => (
            <p key={p} className="max-w-prose text-lg text-pretty text-muted-foreground">
              {p}
            </p>
          ))}
        </Revelar>

        <Revelar retraso={120} className="grid gap-4 sm:grid-cols-2">
          <article className="esmerilado flex flex-col gap-4 rounded-capa p-6 sm:row-span-2 md:p-8">
            <span className="flex size-14 items-center justify-center rounded-full bg-linear-to-b from-(--gota-liquido-inicio) to-(--gota-liquido-fin) text-(--gota-texto) shadow-[inset_0_1px_0_oklch(1_0_0/0.4)]">
              <IconoPrincipal className="size-7" aria-hidden="true" />
            </span>
            <h3 className="text-xl font-semibold text-balance">{principal.titulo}</h3>
            <p className="text-base text-pretty text-muted-foreground">{principal.texto}</p>
          </article>
          {otros.map((v) => {
            const Icono = iconos[v.icono]
            return (
              <article key={v.titulo} className="esmerilado flex gap-4 rounded-tarjeta p-5">
                <Icono className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden="true" />
                <div className="flex flex-col gap-1.5">
                  <h3 className="text-base font-semibold text-balance">{v.titulo}</h3>
                  <p className="text-sm text-pretty text-muted-foreground">{v.texto}</p>
                </div>
              </article>
            )
          })}
        </Revelar>
      </div>

      <Revelar className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h3 className="text-2xl font-semibold tracking-tight md:text-3xl">Programas</h3>
          <p className="text-muted-foreground">
            {muestra ? "Ejemplos de programas, hasta que se publique el catálogo." : "Los programas que hoy tienen convocatorias publicadas."}
          </p>
        </div>
        <Carrusel etiqueta="Programas" claseDiapositiva="w-[82%] sm:w-[22rem]">
          {programas.map((p) => (
            <article key={p.codigo} className="esmerilado flex w-full flex-col gap-4 rounded-capa p-6">
              <div className="flex items-center justify-between gap-2">
                <Badge variant="outline">{p.modalidad}</Badge>
                <span className="font-mono text-sm text-muted-foreground">{p.codigo}</span>
              </div>
              <h4 className="text-xl leading-snug font-semibold text-balance">{p.nombre}</h4>
              <dl className="mt-auto flex flex-col gap-2 text-sm text-muted-foreground">
                <div className="flex items-center gap-2">
                  <dt className="sr-only">Facultad</dt>
                  <GraduationCap className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <dd>{p.facultad}</dd>
                </div>
                <div className="flex items-center gap-2">
                  <dt className="sr-only">Duración</dt>
                  <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <dd className="cifras">Curso de {p.duracion}</dd>
                </div>
              </dl>
            </article>
          ))}
        </Carrusel>
      </Revelar>
    </section>
  )
}
