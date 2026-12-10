"use client"

import Link from "next/link"
import { useMemo, useState, useTransition } from "react"
import { differenceInCalendarDays, parseISO } from "date-fns"
import { toast } from "sonner"
import { Download, FileText, Megaphone, Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ToneBadge } from "@/components/status/status-badge"
import { coincide } from "@/components/institucional/comun"
import { descripcionArchivo, type DocumentoPublico } from "@/lib/convocatorias/documentos"
import { etiquetaEstadoPublico, type ConvocatoriaPublica, type EstadoPublico } from "@/lib/convocatorias/tipos"
import { formatDate } from "@/lib/format"
import { postularAction } from "@/lib/postulaciones/actions"
import { etiquetaModalidad, type Modalidad } from "@/lib/institucional/tipos"

const tono: Record<EstadoPublico, "success" | "info" | "warning" | "neutral"> = {
  proximamente: "info",
  abierta: "success",
  preparacion: "warning",
  en_curso: "neutral",
  cerrada: "neutral",
}

/** Plazo grande de la fila: días hasta el cierre (abierta) o hasta la apertura (próximamente). */
function plazoDe(c: ConvocatoriaPublica, hoy: string): { numero: number | null; texto: string; lectura: string } {
  const dias = (fecha: string) => differenceInCalendarDays(parseISO(fecha.slice(0, 10)), parseISO(hoy))
  if (c.estado === "abierta") {
    const d = dias(c.cierrePostulaciones)
    if (d === 0) return { numero: null, texto: "Cierra hoy", lectura: "Cierra hoy" }
    if (d > 0) {
      const texto = d === 1 ? "día para el cierre" : "días para el cierre"
      return { numero: d, texto, lectura: `${d} ${texto}` }
    }
  }
  if (c.estado === "proximamente") {
    const d = dias(c.aperturaPostulaciones)
    if (d === 0) return { numero: null, texto: "Abre hoy", lectura: "Abre hoy" }
    if (d > 0) {
      const texto = d === 1 ? "día para la apertura" : "días para la apertura"
      return { numero: d, texto, lectura: `${d} ${texto}` }
    }
  }
  return { numero: null, texto: etiquetaEstadoPublico[c.estado], lectura: etiquetaEstadoPublico[c.estado] }
}

function opciones(primera: string, pares: [string, string][]) {
  return [{ label: primera, value: "todos" }, ...pares.map(([value, label]) => ({ label, value }))]
}

function Filtro({ items, value, onChange, etiqueta }: { items: { label: string; value: string }[]; value: string; onChange: (v: string) => void; etiqueta: string }) {
  return (
    <Select items={items} value={value} onValueChange={(v) => onChange((v as string) ?? "todos")}>
      <SelectTrigger className="w-full sm:w-auto sm:min-w-44" aria-label={etiqueta}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((i) => (
            <SelectItem key={i.value} value={i.value}>
              {i.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

/** Catálogo público (§5.4): búsqueda por nombre o código y filtros por facultad, modalidad y estado. */
/** Quién mira el catálogo: sin sesión, un postulante (puede postular) u otro rol (solo consulta). */
export type Visitante = "anonimo" | "postulante" | "otro"

function BotonPostular({ convocatoriaId, visitante, texto = "Postular" }: { convocatoriaId: string; visitante: Visitante; texto?: string }) {
  const [pendiente, startTransition] = useTransition()
  if (visitante === "otro") return null
  if (visitante === "anonimo") return <Button render={<Link href="/login?next=/catalogo" />}>Inicia sesión para postular</Button>
  return (
    <Button
      disabled={pendiente}
      onClick={() =>
        startTransition(async () => {
          // Si todo va bien, la acción redirige a «Mis postulaciones»; aquí solo llegan los errores.
          const r = await postularAction(convocatoriaId)
          if (r && !r.ok) toast.error("No se pudo crear la postulación", { description: r.mensaje })
        })
      }
    >
      {pendiente ? "Abriendo…" : texto}
    </Button>
  )
}

export function CatalogoPublico({
  convocatorias,
  facultades,
  visitante = "anonimo",
  documentos = {},
  hoy,
}: {
  convocatorias: ConvocatoriaPublica[]
  facultades: { id: string; nombre: string }[]
  visitante?: Visitante
  /** Documentos públicos de cada convocatoria, por id (§5.3, D-314). */
  documentos?: Record<string, DocumentoPublico[]>
  /** Fecha de hoy (AAAA-MM-DD, zona horaria configurada), calculada en el servidor para que el plazo no cambie al hidratar. */
  hoy: string
}) {
  const [busqueda, setBusqueda] = useState("")
  const [facultad, setFacultad] = useState("todos")
  const [modalidad, setModalidad] = useState("todos")
  const [estado, setEstado] = useState("todos")
  const [detalle, setDetalle] = useState<ConvocatoriaPublica | null>(null)

  const filas = useMemo(
    () =>
      convocatorias
        .filter(
        (c) =>
          (facultad === "todos" || c.programa.facultad.id === facultad) &&
          (modalidad === "todos" || c.programa.modalidad === modalidad) &&
          (estado === "todos" || c.estado === estado) &&
          coincide(busqueda, c.nombre, c.programa.nombre, c.programa.codigo),
        )
        // Las abiertas primero y, entre ellas, la que cierra antes.
        .sort((a, b) => Number(b.estado === "abierta") - Number(a.estado === "abierta") || (a.estado === "abierta" && b.estado === "abierta" ? a.cierrePostulaciones.localeCompare(b.cierrePostulaciones) : 0)),
    [convocatorias, busqueda, facultad, modalidad, estado],
  )

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <ToggleGroup
            aria-label="Filtrar por estado"
            value={[estado]}
            onValueChange={(v) => setEstado(v[0] ?? "todos")}
            className="bg-(--superficie-vidrio) backdrop-blur-md"
          >
            {opciones("Todas", Object.entries(etiquetaEstadoPublico) as [EstadoPublico, string][]).map((o) => (
              <ToggleGroupItem key={o.value} value={o.value} className="px-3.5">
                {o.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <InputGroup className="bg-(--superficie-vidrio) backdrop-blur-md sm:max-w-xs">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Nombre o código del programa"
              aria-label="Buscar convocatorias"
            />
          </InputGroup>
          <Filtro etiqueta="Filtrar por facultad" value={facultad} onChange={setFacultad} items={opciones("Todas las facultades", facultades.map((f) => [f.id, f.nombre]))} />
          <Filtro
            etiqueta="Filtrar por modalidad"
            value={modalidad}
            onChange={setModalidad}
            items={opciones("Todas las modalidades", Object.entries(etiquetaModalidad) as [Modalidad, string][])}
          />
        </div>
      </div>

      {filas.length === 0 ? (
        <Empty className="esmerilado rounded-capa border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Megaphone />
            </EmptyMedia>
            <EmptyTitle>{convocatorias.length ? "No hay convocatorias con estos filtros" : "No hay convocatorias publicadas"}</EmptyTitle>
            <EmptyDescription>
              {convocatorias.length ? "Prueba con «Todas» en el estado o borra la búsqueda." : "Vuelve pronto: aquí se publican las convocatorias abiertas y las próximas."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="vidrio flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-capa" aria-label="Tablero de convocatorias">
          {filas.map((c) => {
            const plazo = plazoDe(c, hoy)
            return (
              <li key={c.id} className="grid gap-4 p-5 md:grid-cols-[13rem_minmax(0,1fr)_auto] md:items-center md:gap-6 md:p-6">
                <div className="flex flex-col gap-1">
                  {plazo.numero !== null && <span className="font-display text-5xl leading-none font-semibold cifras">{plazo.numero}</span>}
                  <span className={plazo.numero === null ? "font-display text-xl leading-tight font-semibold text-balance" : "text-sm text-muted-foreground"}>{plazo.texto}</span>
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <ToneBadge tone={tono[c.estado]}>{etiquetaEstadoPublico[c.estado]}</ToneBadge>
                    <Badge variant="outline">{etiquetaModalidad[c.programa.modalidad]}</Badge>
                  </div>
                  <h2 className="text-lg leading-snug font-semibold text-balance">{c.nombre}</h2>
                  <p className="text-sm text-muted-foreground">
                    {c.programa.nombre} · {c.programa.facultad.nombre}
                  </p>
                  <p className="text-sm cifras">
                    {c.estado === "proximamente"
                      ? `Abre el ${formatDate(c.aperturaPostulaciones)}`
                      : `Postulaciones: ${formatDate(c.aperturaPostulaciones)} – ${formatDate(c.cierrePostulaciones)}`}
                    {" · "}
                    {c.cupos} cupos · Curso del {formatDate(c.fechaInicio)} al {formatDate(c.fechaFin)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 md:flex-col md:items-stretch">
                  {c.admitePostulaciones && <BotonPostular convocatoriaId={c.id} visitante={visitante} />}
                  <Button variant="outline" onClick={() => setDetalle(c)}>
                    <FileText data-icon="inline-start" />
                    Ver requisitos
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <Dialog open={Boolean(detalle)} onOpenChange={(o) => !o && setDetalle(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {detalle && (
            <>
              <DialogHeader>
                <DialogTitle>{detalle.nombre}</DialogTitle>
                <DialogDescription>
                  {detalle.programa.nombre} ({detalle.programa.codigo}) · {detalle.periodo.nombre}
                </DialogDescription>
              </DialogHeader>
              {(detalle.informacionPublica || detalle.descripcion) && (
                <p className="whitespace-pre-line text-sm">{detalle.informacionPublica ?? detalle.descripcion}</p>
              )}
              <section aria-labelledby="req-publicos" className="flex flex-col gap-2">
                <h3 id="req-publicos" className="font-medium">
                  Documentos que se piden
                </h3>
                {detalle.requisitos.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Esta convocatoria no pide documentos.</p>
                ) : (
                  <ul className="flex flex-col divide-y rounded-lg border">
                    {detalle.requisitos.map((r) => (
                      <li key={r.nombre} className="flex flex-col gap-1 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">{r.nombre}</span>
                          <ToneBadge tone={r.obligatorio ? "info" : "neutral"}>{r.obligatorio ? "Obligatorio" : "Opcional"}</ToneBadge>
                          {r.variosArchivos && <Badge variant="outline">Varios archivos</Badge>}
                        </div>
                        {(r.indicaciones || r.descripcion) && <p className="text-xs text-muted-foreground">{r.indicaciones ?? r.descripcion}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              {(documentos[detalle.id]?.length ?? 0) > 0 && (
                <section aria-labelledby="docs-publicos" className="flex flex-col gap-2">
                  <h3 id="docs-publicos" className="font-medium">
                    Documentos para descargar
                  </h3>
                  <p className="text-sm text-muted-foreground">Publicados por la coordinación; no hace falta iniciar sesión.</p>
                  <ul className="flex flex-col divide-y rounded-lg border">
                    {documentos[detalle.id].map((d) => {
                      const archivo = descripcionArchivo(d.nombre, d.tamano)
                      return (
                        <li key={d.id} className="flex flex-col gap-2 p-3 min-[400px]:flex-row min-[400px]:items-center min-[400px]:justify-between">
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="break-words text-sm font-medium">{d.titulo}</span>
                            {d.descripcion && <span className="break-words text-xs text-muted-foreground">{d.descripcion}</span>}
                            <span className="text-xs text-muted-foreground">{archivo}</span>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            className="shrink-0 self-start"
                            render={<a href={`/descargas/catalogo/${encodeURIComponent(detalle.id)}/${encodeURIComponent(d.id)}`} download />}
                            aria-label={`Descargar ${d.titulo} (${archivo})`}
                          >
                            <Download data-icon="inline-start" />
                            Descargar
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )}
              {detalle.admitePostulaciones && visitante !== "otro" && (
                <DialogFooter>
                  {visitante === "anonimo" && (
                    <Button variant="ghost" render={<Link href="/registro" />}>
                      Crear mi cuenta
                    </Button>
                  )}
                  <BotonPostular convocatoriaId={detalle.id} visitante={visitante} texto="Postular a esta convocatoria" />
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
