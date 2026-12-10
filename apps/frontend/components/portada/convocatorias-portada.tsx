"use client"

import Link from "next/link"
import { useState } from "react"
import { ArrowRight, FileText, Megaphone } from "lucide-react"
import { Carrusel } from "@/components/portada/carrusel"
import { Revelar } from "@/components/portada/revelar"
import { BotonPostular, DetalleConvocatoria, type Visitante } from "@/components/convocatorias/catalogo-publico"
import { ToneBadge } from "@/components/status/status-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import type { DocumentoPublico } from "@/lib/convocatorias/documentos"
import { plazoDe, tonoEstadoPublico } from "@/lib/convocatorias/plazo"
import { etiquetaEstadoPublico, type ConvocatoriaPublica } from "@/lib/convocatorias/tipos"
import { formatDate } from "@/lib/format"
import { etiquetaModalidad } from "@/lib/institucional/tipos"

/** Convocatorias vigentes en un carrusel de tarjetas; «Postular» y «Ver requisitos» funcionan como en el catálogo. */
export function ConvocatoriasPortada({
  convocatorias,
  documentos,
  visitante,
  hoy,
  error,
}: {
  convocatorias: ConvocatoriaPublica[]
  documentos: Record<string, DocumentoPublico[]>
  visitante: Visitante
  hoy: string
  /** Mensaje si el catálogo no se pudo leer. */
  error?: string
}) {
  const [detalle, setDetalle] = useState<ConvocatoriaPublica | null>(null)

  return (
    <section id="convocatorias" aria-labelledby="titulo-convocatorias" className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-20 md:px-8 md:py-28">
      <Revelar className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-2xl flex-col gap-3">
          <h2 id="titulo-convocatorias" className="text-3xl leading-tight font-semibold tracking-tight text-balance md:text-4xl">
            Convocatorias para postular
          </h2>
          <p className="text-lg text-pretty text-muted-foreground">Fechas, cupos y documentos que se piden, antes de que crees tu cuenta.</p>
        </div>
        <Button variant="outline" size="lg" className="h-11 px-5" render={<Link href="/catalogo" />}>
          Ver todas
          <ArrowRight data-icon="inline-end" />
        </Button>
      </Revelar>

      {convocatorias.length === 0 ? (
        <Empty className="esmerilado rounded-capa border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Megaphone />
            </EmptyMedia>
            <EmptyTitle>{error ? "No pudimos cargar las convocatorias" : "No hay convocatorias abiertas por ahora"}</EmptyTitle>
            <EmptyDescription>
              {error ?? "Vuelve pronto: aquí se publican las convocatorias abiertas y las próximas. Mientras tanto, mira cómo es el proceso de postulación."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Revelar>
          <Carrusel etiqueta="Convocatorias" claseDiapositiva="w-[88%] sm:w-[25rem]">
            {convocatorias.map((c) => {
              const plazo = plazoDe(c, hoy)
              return (
                <article key={c.id} className="vidrio flex w-full flex-col gap-5 rounded-capa p-6 md:p-7" aria-label={c.nombre}>
                  <div className="flex flex-wrap items-center gap-2">
                    <ToneBadge tone={tonoEstadoPublico[c.estado]}>{etiquetaEstadoPublico[c.estado]}</ToneBadge>
                    <Badge variant="outline">{etiquetaModalidad[c.programa.modalidad]}</Badge>
                  </div>
                  <div className="flex flex-col gap-1">
                    {plazo.numero !== null && <span className="font-display text-6xl leading-none font-semibold cifras">{plazo.numero}</span>}
                    <span className={plazo.numero === null ? "font-display text-2xl leading-tight font-semibold text-balance" : "text-sm text-muted-foreground"}>{plazo.texto}</span>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <h3 className="text-lg leading-snug font-semibold text-balance">{c.nombre}</h3>
                    <p className="text-sm text-muted-foreground">
                      {c.programa.nombre} · {c.programa.facultad.nombre}
                    </p>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm cifras">
                    <div>
                      <dt className="text-muted-foreground">{c.estado === "proximamente" ? "Abre" : "Postulaciones"}</dt>
                      <dd className="font-medium">{c.estado === "proximamente" ? formatDate(c.aperturaPostulaciones) : `hasta el ${formatDate(c.cierrePostulaciones)}`}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Cupos</dt>
                      <dd className="font-medium">{c.cupos}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-muted-foreground">Curso</dt>
                      <dd className="font-medium">
                        {formatDate(c.fechaInicio)} al {formatDate(c.fechaFin)}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-auto flex flex-col gap-2 pt-1">
                    {c.admitePostulaciones && <BotonPostular convocatoriaId={c.id} visitante={visitante} />}
                    <Button variant="outline" onClick={() => setDetalle(c)}>
                      <FileText data-icon="inline-start" />
                      Ver requisitos
                    </Button>
                  </div>
                </article>
              )
            })}
          </Carrusel>
        </Revelar>
      )}

      <DetalleConvocatoria detalle={detalle} onClose={() => setDetalle(null)} visitante={visitante} documentos={documentos} />
    </section>
  )
}
