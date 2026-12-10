import Link from "next/link"
import { ArrowRight, Mail, MapPin, Phone, Quote } from "lucide-react"
import { Carrusel } from "@/components/portada/carrusel"
import { Preguntas } from "@/components/portada/preguntas"
import { Revelar } from "@/components/portada/revelar"
import { Button } from "@/components/ui/button"
import { preguntas, testimonios } from "@/lib/portada/contenido"
import type { ConfiguracionPublica } from "@/lib/institucion/tipos"

/** Testimonios de muestra (carrusel automático pausable) y preguntas frecuentes. */
export function TestimoniosYPreguntas() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-20 px-4 py-20 md:px-8 md:py-28">
      <Revelar>
        <section id="testimonios" aria-label="Testimonios">
        <Carrusel etiqueta="Testimonios de ejemplo" claseDiapositiva="w-full" autoavance={7000}>
          {testimonios.map((t) => (
            <figure key={t.nombre} className="esmerilado flex w-full flex-col gap-5 rounded-capa p-7 md:p-10">
              <Quote className="size-8 text-primary" aria-hidden="true" />
              <blockquote className="max-w-3xl text-xl leading-relaxed font-medium text-pretty md:text-2xl">{t.texto}</blockquote>
              <figcaption className="flex flex-col text-sm">
                <span className="font-semibold">{t.nombre}</span>
                <span className="text-muted-foreground">{t.detalle}</span>
              </figcaption>
            </figure>
          ))}
        </Carrusel>
        </section>
      </Revelar>

      <section id="preguntas" aria-labelledby="titulo-preguntas" className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-14">
        <Revelar className="flex flex-col gap-3">
          <h2 id="titulo-preguntas" className="text-3xl leading-tight font-semibold tracking-tight text-balance md:text-4xl">
            Preguntas frecuentes
          </h2>
          <p className="max-w-md text-lg text-pretty text-muted-foreground">Lo que casi todos preguntan antes de postular.</p>
        </Revelar>
        <Revelar retraso={100}>
          <Preguntas preguntas={preguntas} />
        </Revelar>
      </section>
    </div>
  )
}

/** Banda final de acción y pie con el contacto institucional (de la configuración, si existe). */
export function CierreYPie({ marca }: { marca: ConfiguracionPublica }) {
  const { contacto } = marca
  const hayContacto = Boolean(contacto.correo || contacto.telefono || contacto.direccion)
  return (
    <>
      <section aria-labelledby="titulo-cierre" className="mx-auto w-full max-w-6xl px-4 pb-20 md:px-8 md:pb-28">
        <Revelar>
          <div className="vidrio flex flex-col items-start gap-6 rounded-capa p-7 md:flex-row md:items-center md:justify-between md:gap-10 md:p-12">
            <div className="flex max-w-xl flex-col gap-3">
              <h2 id="titulo-cierre" className="font-display text-2xl leading-tight font-semibold tracking-tight text-balance md:text-4xl">
                ¿Listo para postular?
              </h2>
              <p className="text-lg text-pretty text-muted-foreground">Crea tu cuenta en unos minutos y deja lista tu postulación antes del cierre.</p>
            </div>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Button size="lg" className="h-12 px-6 text-base" render={<Link href="/registro" />}>
                Crear mi cuenta
                <ArrowRight data-icon="inline-end" />
              </Button>
              <Button size="lg" variant="outline" className="h-12 px-6 text-base" render={<Link href="/login" />}>
                Ya tengo cuenta
              </Button>
            </div>
          </div>
        </Revelar>
      </section>

      <footer className="mx-auto w-full max-w-6xl px-4 pb-10 md:px-8">
        <div className="esmerilado grid gap-8 rounded-capa p-7 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] md:p-9">
          <div className="flex flex-col gap-2">
            <p className="text-lg font-semibold">{marca.nombre}</p>
            {marca.unidad && <p className="text-muted-foreground">{marca.unidad}</p>}
            {hayContacto && (
              <ul className="mt-2 flex flex-col gap-2 text-sm text-muted-foreground">
                {contacto.correo && (
                  <li className="flex items-center gap-2">
                    <Mail className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    <a href={`mailto:${contacto.correo}`} className="break-all underline-offset-4 hover:underline">
                      {contacto.correo}
                    </a>
                  </li>
                )}
                {contacto.telefono && (
                  <li className="flex items-center gap-2">
                    <Phone className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="cifras">{contacto.telefono}</span>
                  </li>
                )}
                {contacto.direccion && (
                  <li className="flex items-center gap-2">
                    <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    {contacto.direccion}
                  </li>
                )}
              </ul>
            )}
          </div>
          <nav aria-label="Enlaces del pie" className="flex flex-col gap-2 text-sm">
            <p className="font-semibold">Para postulantes</p>
            <Link href="/catalogo" className="w-fit text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Catálogo de convocatorias</Link>
            <Link href="/registro" className="w-fit text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Crear cuenta</Link>
            <Link href="/login" className="w-fit text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Iniciar sesión</Link>
          </nav>
          <nav aria-label="Enlaces de verificación" className="flex flex-col gap-2 text-sm">
            <p className="font-semibold">Verificación</p>
            <Link href="/verificar" className="w-fit text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Verificar un comprobante</Link>
            <a href="#preguntas" className="w-fit text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Preguntas frecuentes</a>
          </nav>
        </div>
      </footer>
    </>
  )
}
