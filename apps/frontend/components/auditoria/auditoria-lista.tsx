import Link from "next/link"
import { ChevronRight, History, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ProgramaEvento } from "@/components/auditoria/auditoria-detalle"
import { hayFiltros, hrefAuditoria, isoAFechaVista, type CatalogoAuditoriaApi, type ErroresFiltro, type EventoAuditoriaApi, type FiltroAuditoria, type PaginaAuditoriaApi } from "@/lib/auditoria/tipos"

const claseSelect =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"

function Campo({ id, etiqueta, error, ayudaTexto, children }: { id: string; etiqueta: string; error?: string; ayudaTexto?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {etiqueta}
      </label>
      {children}
      {ayudaTexto && (
        <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
          {ayudaTexto}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

const ayuda = (id: string, error?: string, conAyuda = false) => {
  const ids = [conAyuda ? `${id}-ayuda` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ")
  return { ...(error ? { "aria-invalid": true as const } : {}), ...(ids ? { "aria-describedby": ids } : {}) }
}

interface Programa { id: string; codigo: string; nombre: string }

export function FormularioAuditoria({ filtro, errores, catalogo, programas }: { filtro: FiltroAuditoria; errores: ErroresFiltro; catalogo: CatalogoAuditoriaApi; programas: Programa[] }) {
  const acciones = filtro.categoria ? catalogo.acciones.filter((a) => a.categoria === filtro.categoria) : catalogo.acciones
  const porCategoria = catalogo.categorias.map((c) => ({ c, items: acciones.filter((a) => a.categoria === c.clave) })).filter((g) => g.items.length > 0)
  return (
    <form method="get" action="/auditoria" role="search" aria-label="Filtros de la auditoría" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Campo id="a-desde" etiqueta="Desde" error={errores.desde} ayudaTexto="Hora de Ecuador. El rango aplicado se muestra abajo en DD/MM/AAAA.">
        <Input id="a-desde" name="desde" type="date" defaultValue={filtro.desde ?? ""} className="h-11" {...ayuda("a-desde", errores.desde, true)} />
      </Campo>
      <Campo id="a-hasta" etiqueta="Hasta" error={errores.hasta} ayudaTexto="Hora de Ecuador. El rango aplicado se muestra abajo en DD/MM/AAAA.">
        <Input id="a-hasta" name="hasta" type="date" defaultValue={filtro.hasta ?? ""} className="h-11" {...ayuda("a-hasta", errores.hasta, true)} />
      </Campo>
      <Campo id="a-categoria" etiqueta="Categoría" error={errores.categoria}>
        <select id="a-categoria" name="categoria" defaultValue={filtro.categoria ?? ""} className={claseSelect} {...ayuda("a-categoria", errores.categoria)}>
          <option value="">Todas</option>
          {catalogo.categorias.map((c) => (
            <option key={c.clave} value={c.clave}>
              {c.etiqueta}
            </option>
          ))}
        </select>
      </Campo>
      <Campo id="a-accion" etiqueta="Acción" error={errores.accion} ayudaTexto="Las acciones se filtran por categoría al aplicar">
        <select id="a-accion" name="accion" defaultValue={filtro.accion ?? ""} className={claseSelect} {...ayuda("a-accion", errores.accion, true)}>
          <option value="">Todas{filtro.categoria ? " de la categoría" : ""}</option>
          {porCategoria.map(({ c, items }) => (
            <optgroup key={c.clave} label={c.etiqueta}>
              {items.map((a) => (
                <option key={a.clave} value={a.clave}>
                  {a.etiqueta}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Campo>
      <Campo id="a-recurso" etiqueta="Recurso" error={errores.recurso}>
        <select id="a-recurso" name="recurso" defaultValue={filtro.recurso ?? ""} className={claseSelect} {...ayuda("a-recurso", errores.recurso)}>
          <option value="">Todos</option>
          {catalogo.recursos.map((r) => (
            <option key={r.clave} value={r.clave}>
              {r.etiqueta}
            </option>
          ))}
        </select>
      </Campo>
      <Campo id="a-recurso-id" etiqueta="Identificador del recurso" error={errores.recursoId}>
        <Input id="a-recurso-id" name="recursoId" defaultValue={filtro.recursoId ?? ""} maxLength={40} className="h-11" {...ayuda("a-recurso-id", errores.recursoId)} />
      </Campo>
      {programas.length > 0 && (
        <Campo id="a-programa" etiqueta="Programa" error={errores.programaId}>
          <select id="a-programa" name="programaId" defaultValue={filtro.programaId ?? ""} className={claseSelect} {...ayuda("a-programa", errores.programaId)}>
            <option value="">Todos</option>
            {programas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.codigo} · {p.nombre}
              </option>
            ))}
          </select>
        </Campo>
      )}
      <Campo id="a-actor" etiqueta="Correo del usuario" error={errores.actor}>
        <Input id="a-actor" name="actor" type="email" defaultValue={filtro.actor ?? ""} maxLength={254} placeholder="correo exacto" className="h-11" {...ayuda("a-actor", errores.actor)} />
      </Campo>
      <Campo id="a-origen" etiqueta="Origen" error={errores.origen}>
        <select id="a-origen" name="origen" defaultValue={filtro.origen ?? ""} className={claseSelect} {...ayuda("a-origen", errores.origen)}>
          <option value="">Todos</option>
          <option value="usuario">Usuario</option>
          <option value="sistema">Sistema</option>
        </select>
      </Campo>
      <div className="flex flex-wrap items-end gap-2">
        <Button type="submit" className="min-h-11">
          Aplicar filtros
        </Button>
        <Button variant="outline" className="min-h-11" render={<Link href="/auditoria" />}>
          Limpiar filtros
        </Button>
      </div>
    </form>
  )
}

const usuarioTexto = (e: EventoAuditoriaApi) => e.actor?.nombre || e.actor?.correo || "Sistema"

export function ResultadoAuditoria({ pagina, filtro, actual }: { pagina: PaginaAuditoriaApi; filtro: FiltroAuditoria; actual: string }) {
  const conFiltros = hayFiltros(filtro)
  const conIp = pagina.eventos.some((e) => "direccionIp" in e)
  const detalle = (e: EventoAuditoriaApi) => `/auditoria/${encodeURIComponent(e.id)}?volver=${encodeURIComponent(actual)}`
  const nombreEnlace = (e: EventoAuditoriaApi) => `Ver detalle: ${e.accionEtiqueta}, ${e.fecha.texto}`
  const anteriores = filtro.cursor ? hrefAuditoria(filtro, "") : null

  return (
    <div className="flex flex-col gap-4">
      {conFiltros && (
        <p className="text-sm text-muted-foreground tabular-nums" role="status">
          {pagina.eventos.length} {pagina.eventos.length === 1 ? "evento" : "eventos"} en esta página.
          {filtro.desde || filtro.hasta ? ` Rango: ${filtro.desde ? isoAFechaVista(filtro.desde) : "sin inicio"} a ${filtro.hasta ? isoAFechaVista(filtro.hasta) : "sin fin"}.` : ""}
        </p>
      )}
      {pagina.eventos.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <History />
            </EmptyMedia>
            <EmptyTitle>No hay eventos con estos filtros</EmptyTitle>
            <EmptyDescription>{conFiltros ? "Prueba con otros filtros o límpialos." : "Aún no hay eventos que puedas consultar."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="hidden rounded-xl border sm:block">
            <Table>
              <caption className="sr-only">Eventos de auditoría, del más reciente al más antiguo</caption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Fecha y hora</TableHead>
                  <TableHead scope="col">Usuario</TableHead>
                  <TableHead scope="col">Acción</TableHead>
                  <TableHead scope="col">Recurso</TableHead>
                  <TableHead scope="col">Programa</TableHead>
                  {conIp && <TableHead scope="col">IP informada</TableHead>}
                  <TableHead scope="col">
                    <span className="sr-only">Detalle</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagina.eventos.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="whitespace-nowrap tabular-nums">{e.fecha.texto}</TableCell>
                    <TableCell className="max-w-48 break-words whitespace-normal">{usuarioTexto(e)}</TableCell>
                    <TableCell className="whitespace-normal">
                      <span className="font-medium">{e.accionEtiqueta}</span>
                      <span className="block text-xs text-muted-foreground">{e.categoriaEtiqueta}</span>
                    </TableCell>
                    <TableCell className="whitespace-normal">{e.recursoEtiqueta}</TableCell>
                    <TableCell className="max-w-56 whitespace-normal"><ProgramaEvento p={e.programa} /></TableCell>
                    {conIp && <TableCell className="tabular-nums">{e.direccionIp ?? "—"}</TableCell>}
                    <TableCell>
                      <Button variant="outline" size="sm" render={<Link href={detalle(e)} aria-label={nombreEnlace(e)} />}>
                        Ver detalle
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="flex flex-col gap-3 sm:hidden" aria-label="Eventos de auditoría">
            {pagina.eventos.map((e) => (
              <li key={e.id} className="flex flex-col gap-1 rounded-xl border p-3 text-sm">
                <span className="font-medium break-words">{e.accionEtiqueta}</span>
                <span className="text-xs text-muted-foreground">{e.categoriaEtiqueta}</span>
                <span className="tabular-nums">{e.fecha.texto}</span>
                <span className="break-words">Usuario: {usuarioTexto(e)}</span>
                <span className="break-words">Recurso: {e.recursoEtiqueta}</span>
                <span className="break-words">Programa: <ProgramaEvento p={e.programa} /></span>
                {conIp && <span className="tabular-nums">IP informada: {e.direccionIp ?? "—"}</span>}
                <Button variant="outline" className="mt-2 min-h-11" render={<Link href={detalle(e)} aria-label={nombreEnlace(e)} />}>
                  Ver detalle
                  <ChevronRight data-icon="inline-end" />
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {(pagina.siguiente || filtro.cursor) && (
        <nav aria-label="Paginación de la auditoría" className="flex flex-wrap items-center justify-between gap-3">
          {anteriores ? (
            <Button variant="outline" className="min-h-11" render={<Link href={anteriores} />}>
              Volver a los más recientes
            </Button>
          ) : (
            <span />
          )}
          {pagina.siguiente && (
            <Button variant="outline" className="min-h-11" render={<Link href={hrefAuditoria(filtro, pagina.siguiente)} />}>
              Más antiguos
              <ChevronRight data-icon="inline-end" />
            </Button>
          )}
        </nav>
      )}
    </div>
  )
}

export function NotaAuditoria({ alcance }: { alcance?: "global" | "programas" }) {
  return (
    <p className="flex items-start gap-2 text-sm text-muted-foreground">
      <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        La auditoría no se puede modificar ni borrar. {alcance === "global" ? "Ves los eventos de todo el sistema. Horas de Ecuador." : "Ves solo los eventos de los programas que coordinas. Horas de Ecuador."}
      </span>
    </p>
  )
}
