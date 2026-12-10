import type { ComponentProps } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, FileBarChart, Info, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { ToneBadge } from "@/components/status/status-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Campo, ayuda, claseSelect } from "@/components/filtros/campo"
import { isoAFechaVista } from "@/lib/auditoria/tipos"
import {
  agruparReportes, esNumerica, hrefReporte, textoAlcance, textoCelda, textoResultados, totalPaginas, vecinas,
  type DefinicionReporteApi, type ErroresReporte, type FiltroDefinicionApi, type FiltrosReporte, type PaginaReporteApi,
} from "@/lib/reportes/tipos"

export const AVISO_PENDIENTE = "Pendiente de definición institucional"

export function AvisosPendientes({ pendientes }: { pendientes: string[] }) {
  if (pendientes.length === 0) return null
  return (
    <aside aria-label={AVISO_PENDIENTE} className="flex items-start gap-2 rounded-tarjeta esmerilado p-3 text-sm">
      <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div>
        <p className="font-medium">{AVISO_PENDIENTE}</p>
        <ul className="list-disc pl-4 text-muted-foreground">
          {pendientes.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </div>
    </aside>
  )
}

/** Índice de reportes agrupado. Los no disponibles muestran su motivo y no llevan enlace. */
export function IndiceReportes({ reportes }: { reportes: DefinicionReporteApi[] }) {
  const grupos = agruparReportes(reportes)
  if (grupos.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileBarChart />
          </EmptyMedia>
          <EmptyTitle>No hay reportes para tu rol</EmptyTitle>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-8">
      {grupos.map((g) => (
        <section key={g.clave} aria-labelledby={`grupo-${g.clave}`} className="flex flex-col gap-3">
          <h2 id={`grupo-${g.clave}`} className="text-lg font-semibold">
            {g.etiqueta}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.reportes.map((r) => (
              <li key={r.tipo} className="flex min-w-0 flex-col gap-2 rounded-tarjeta esmerilado p-4">
                <h3 className="font-medium break-words">
                  {r.disponible ? (
                    <Link href={`/reportes/${encodeURIComponent(r.tipo)}`} className="underline-offset-4 hover:underline focus-visible:underline">
                      {r.titulo}
                    </Link>
                  ) : (
                    r.titulo
                  )}
                </h3>
                <p className="text-sm text-muted-foreground">{r.descripcion}</p>
                {!r.disponible && (
                  <p className="text-sm">
                    <span className="font-medium">No disponible.</span> {r.motivoNoDisponible}
                  </p>
                )}
                {r.disponible && r.pendientes.length > 0 && <p className="text-xs text-muted-foreground">{r.pendientes.join(" ")}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export interface OpcionesFiltros {
  programa?: { valor: string; etiqueta: string }[]
  convocatoria?: { valor: string; etiqueta: string }[]
  periodo?: { valor: string; etiqueta: string }[]
  facultad?: { valor: string; etiqueta: string }[]
  curso?: { valor: string; etiqueta: string }[]
}

function CampoFiltro({ d, valor, error, opciones }: { d: FiltroDefinicionApi; valor: string; error?: string; opciones: OpcionesFiltros }) {
  const id = `r-${d.clave}`
  if (d.tipo === "fecha") {
    return (
      <Campo id={id} etiqueta={d.etiqueta} error={error} ayudaTexto="Hora de Ecuador. El rango aplicado se muestra abajo en DD/MM/AAAA.">
        <Input id={id} name={d.clave} type="date" defaultValue={valor} className="h-11" {...ayuda(id, error, true)} />
      </Campo>
    )
  }
  if (d.tipo === "booleano") {
    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input id={id} name={d.clave} type="checkbox" value="true" defaultChecked={valor === "true"} className="size-5" {...ayuda(id, error)} />
          {d.etiqueta}
        </label>
        {error && (
          <p id={`${id}-error`} className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    )
  }
  const lista = d.tipo === "estado" ? d.opciones : opciones[d.tipo as keyof OpcionesFiltros]
  if (lista && lista.length > 0 && (d.tipo === "estado" || lista.some((o) => o.valor === valor) || !valor)) {
    return (
      <Campo id={id} etiqueta={d.etiqueta} error={error}>
        <select id={id} name={d.clave} defaultValue={valor} className={claseSelect} {...ayuda(id, error)}>
          <option value="">Todos</option>
          {lista.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.etiqueta}
            </option>
          ))}
        </select>
      </Campo>
    )
  }
  // Sin lista disponible para el rol: se escribe el identificador.
  return (
    <Campo id={id} etiqueta={`${d.etiqueta} (identificador)`} error={error}>
      <Input id={id} name={d.clave} defaultValue={valor} maxLength={40} className="h-11" {...ayuda(id, error)} />
    </Campo>
  )
}

export function FormularioReporte({ tipo, titulo, filtrosDef, filtros, errores, opciones }: { tipo: string; titulo: string; filtrosDef: FiltroDefinicionApi[]; filtros: FiltrosReporte; errores: ErroresReporte; opciones: OpcionesFiltros }) {
  if (filtrosDef.length === 0) return null
  return (
    <form method="get" action={`/reportes/${encodeURIComponent(tipo)}`} role="search" aria-label={`Filtros del reporte ${titulo}`} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {filtrosDef.map((d) => (
        <CampoFiltro key={d.clave} d={d} valor={filtros[d.clave] ?? ""} error={errores[d.clave]} opciones={opciones} />
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <Button type="submit" className="min-h-11">
          Aplicar filtros
        </Button>
        <Button variant="outline" className="min-h-11" render={<Link href={hrefReporte(tipo, {})} />}>
          Limpiar filtros
        </Button>
      </div>
    </form>
  )
}

/** `hrefPagina` permite paginar en otra ruta distinta de /reportes/[tipo] (por ejemplo /tutores). */
/** Tono de la cápsula de una columna «estado» según su texto; lo desconocido queda neutro. */
function tonoEstado(texto: string): ComponentProps<typeof ToneBadge>["tone"] {
  const t = texto.toLowerCase()
  if (/(inactiv|rechaz|retirad|cancelad|suspendid|vencid)/.test(t)) return "danger"
  if (/(pendient|borrador|espera)/.test(t)) return "warning"
  if (/(activ|aprobad|admitid|abiert|publicad|vigente|matriculad)/.test(t)) return "success"
  return "neutral"
}

function celda(valor: Parameters<typeof textoCelda>[0], tipo: Parameters<typeof textoCelda>[1]) {
  const texto = textoCelda(valor, tipo)
  if (tipo !== "estado" || texto === "—") return texto
  return <ToneBadge tone={tonoEstado(texto)}>{texto}</ToneBadge>
}

export function ResultadoReporte({ tipo, datos, filtros, hrefPagina }: { tipo: string; datos: PaginaReporteApi; filtros: FiltrosReporte; hrefPagina?: (pagina: number) => string }) {
  const enlace = hrefPagina ?? ((n: number) => hrefReporte(tipo, filtros, n))
  const { columnas, filas, total, pagina, tamano } = datos
  const ultima = totalPaginas(total, tamano)
  const { anterior, siguiente } = vecinas(pagina, total, tamano)
  const alcance = textoAlcance(datos.alcance)
  const rango = filtros.desde || filtros.hasta ? ` Rango: ${filtros.desde ? isoAFechaVista(filtros.desde) : "sin inicio"} a ${filtros.hasta ? isoAFechaVista(filtros.hasta) : "sin fin"}.` : ""
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1 text-sm text-muted-foreground">
        <p role="status" className="tabular-nums">
          {textoResultados(total)}.{rango}
        </p>
        <p className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{alcance}</span>
        </p>
        <p className="tabular-nums">Generado el {datos.generadoEn.texto}</p>
      </div>
      {filas.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileBarChart />
            </EmptyMedia>
            <EmptyTitle>No hay datos con estos filtros</EmptyTitle>
            <EmptyDescription>Prueba con otros filtros o límpialos.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="hidden min-w-0 overflow-x-auto rounded-tarjeta esmerilado sm:block [&_[data-slot=table-container]]:overflow-visible" tabIndex={0} role="region" aria-label={`Tabla del reporte ${datos.titulo}, desplázate horizontalmente`}>
            <Table>
              <caption className="sr-only">
                {datos.titulo}. {alcance} Página {pagina} de {ultima}.
              </caption>
              <TableHeader>
                <TableRow>
                  {columnas.map((c) => (
                    <TableHead key={c.clave} scope="col" className={esNumerica(c.tipo) ? "text-right" : undefined}>
                      {c.etiqueta}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filas.map((f, i) => (
                  <TableRow key={i}>
                    {columnas.map((c) => (
                      <TableCell key={c.clave} className={esNumerica(c.tipo) ? "text-right tabular-nums" : "break-words whitespace-normal"}>
                        {celda(f[c.clave], c.tipo)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="flex flex-col gap-3 sm:hidden" aria-label={datos.titulo}>
            {filas.map((f, i) => (
              <li key={i} className="rounded-tarjeta esmerilado p-3 text-sm">
                <dl className="flex flex-col gap-1">
                  {columnas.map((c) => (
                    <div key={c.clave} className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">{c.etiqueta}</dt>
                      <dd className="break-words tabular-nums">{celda(f[c.clave], c.tipo)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
      {ultima > 1 && (
        <nav aria-label="Paginación del reporte" className="flex flex-wrap items-center justify-between gap-3">
          {anterior ? (
            <Button variant="outline" className="min-h-11" render={<Link href={enlace(anterior)} />}>
              <ChevronLeft data-icon="inline-start" />
              Anterior
            </Button>
          ) : (
            <span />
          )}
          <span className="text-sm tabular-nums">
            Página {pagina} de {ultima}
          </span>
          {siguiente ? (
            <Button variant="outline" className="min-h-11" render={<Link href={enlace(siguiente)} />}>
              Siguiente
              <ChevronRight data-icon="inline-end" />
            </Button>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  )
}
