import Link from "next/link"
import { ChevronLeft, ChevronRight, History } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { ToneBadge } from "@/components/status/status-badge"
import { fechaDiaLegible } from "@/lib/admisiones/tipos"
import {
  CANALES,
  CATEGORIAS,
  errorCorto,
  ESTADOS_ENVIO,
  etiquetaCanal,
  etiquetaCategoria,
  etiquetaEstadoEnvio,
  hrefHistorial,
  rangoInvertido,
  textoCategoria,
  textoPagina,
  textoTipo,
  TIPOS,
  totalPaginas,
  type EstadoEnvioApi,
  type FiltroHistorial,
  type PaginaHistorialApi,
} from "@/lib/notificaciones/tipos"

const claseSelect =
  "h-11 w-full min-w-0 rounded-full border border-input bg-(--superficie-esmerilada) sin-transparencia:bg-(--superficie-opaca) px-3.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm "

function Campo({ id, etiqueta, children }: { id: string; etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {etiqueta}
      </label>
      {children}
    </div>
  )
}

const tono = (e: EstadoEnvioApi) => (e === "enviado" ? "success" : e === "fallido" ? "danger" : e === "pendiente" ? "info" : "neutral")

/** Historial de envíos (§14.5), solo administración. Los filtros y la página viajan en la URL (formulario GET). */
export function HistorialNotificaciones({ pagina: p, filtro }: { pagina: PaginaHistorialApi; filtro: FiltroHistorial }) {
  const paginas = totalPaginas(p.total, p.tamano)
  const conFiltros = Object.keys(filtro).some((k) => k !== "pagina")
  return (
    <div className="flex flex-col gap-4">
      <form method="get" action="/notificaciones" role="search" aria-label="Filtros del historial" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <input type="hidden" name="vista" value="historial" />
        <Campo id="h-usuario" etiqueta="Destinatario">
          <Input id="h-usuario" name="usuario" defaultValue={filtro.usuario ?? ""} maxLength={100} placeholder="Nombre o correo" className="h-11" />
        </Campo>
        <Campo id="h-categoria" etiqueta="Categoría">
          <select id="h-categoria" name="categoria" defaultValue={filtro.categoria ?? ""} className={claseSelect}>
            <option value="">Todas</option>
            {CATEGORIAS.map((c) => (
              <option key={c} value={c}>
                {etiquetaCategoria[c]}
              </option>
            ))}
          </select>
        </Campo>
        <Campo id="h-tipo" etiqueta="Tipo">
          <select id="h-tipo" name="tipo" defaultValue={filtro.tipo ?? ""} className={claseSelect}>
            <option value="">Todos</option>
            {Object.entries(TIPOS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Campo>
        <Campo id="h-canal" etiqueta="Canal">
          <select id="h-canal" name="canal" defaultValue={filtro.canal ?? ""} className={claseSelect}>
            <option value="">Todos</option>
            {CANALES.map((c) => (
              <option key={c} value={c}>
                {etiquetaCanal[c]}
              </option>
            ))}
          </select>
        </Campo>
        <Campo id="h-estado" etiqueta="Estado">
          <select id="h-estado" name="estado" defaultValue={filtro.estado ?? ""} className={claseSelect}>
            <option value="">Todos</option>
            {ESTADOS_ENVIO.map((e) => (
              <option key={e} value={e}>
                {etiquetaEstadoEnvio[e]}
              </option>
            ))}
          </select>
        </Campo>
        <Campo id="h-desde" etiqueta="Desde">
          <Input id="h-desde" name="desde" type="date" defaultValue={filtro.desde ?? ""} className="h-11" />
        </Campo>
        <Campo id="h-hasta" etiqueta="Hasta">
          <Input id="h-hasta" name="hasta" type="date" defaultValue={filtro.hasta ?? ""} className="h-11" />
        </Campo>
        <div className="flex items-end gap-2">
          <Button type="submit" className="min-h-11">
            Filtrar
          </Button>
          {conFiltros && (
            <Button variant="outline" className="min-h-11" render={<Link href="/notificaciones?vista=historial" />}>
              Limpiar
            </Button>
          )}
        </div>
      </form>

      {rangoInvertido(filtro) && (
        <Alert role="status">
          <AlertDescription>La fecha «Desde» es posterior a «Hasta»: no habrá resultados.</AlertDescription>
        </Alert>
      )}

      {(filtro.desde || filtro.hasta) && (
        <p className="text-sm text-muted-foreground tabular-nums">
          Rango aplicado: {filtro.desde ? fechaDiaLegible(filtro.desde) : "sin inicio"} a {filtro.hasta ? fechaDiaLegible(filtro.hasta) : "sin fin"}.
        </p>
      )}

      {/* role="status" solo al filtrar (primera página con filtros); al paginar no se repite. */}
      <p className="text-sm text-muted-foreground" role={conFiltros && p.pagina === 1 ? "status" : undefined}>
        {p.total} {p.total === 1 ? "notificación" : "notificaciones"}. Horas de Ecuador.
      </p>

      {p.historial.length === 0 && p.total > 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <History />
            </EmptyMedia>
            <EmptyTitle>Esta página no existe</EmptyTitle>
            <EmptyDescription>Ya no hay registros en la página {p.pagina}.</EmptyDescription>
          </EmptyHeader>
          <Button variant="outline" className="min-h-11" render={<Link href={hrefHistorial(filtro, 1)} />}>
            Ir a la primera página
          </Button>
        </Empty>
      ) : p.historial.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <History />
            </EmptyMedia>
            <EmptyTitle>{conFiltros ? "Sin resultados con esos filtros" : "Aún no hay notificaciones en el historial"}</EmptyTitle>
            <EmptyDescription>{conFiltros ? "Prueba con otros filtros o límpialos." : "Aquí aparecerá cada aviso con el resultado de cada canal."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="rounded-tarjeta esmerilado">
          <div className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)] gap-4 border-b bg-muted/50 px-4 py-2 text-sm font-medium lg:grid" aria-hidden="true">
            <span>Destinatario</span>
            <span>Tipo y fecha</span>
            <span>Canales</span>
          </div>
          <ul className="divide-y">
            {p.historial.map((r) => (
              <li key={r.id} className="flex flex-col gap-3 px-4 py-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)] lg:gap-4">
                <div className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium break-words">{`${r.destinatario.nombres} ${r.destinatario.apellidos}`.trim() || "Sin nombre"}</span>
                  <span className="text-xs text-muted-foreground break-all">{r.destinatario.correo}</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-sm">{textoTipo(r.tipo)}</span>
                  <span className="text-xs text-muted-foreground">{textoCategoria(r.categoria)}</span>
                  {r.creadaEn && <span className="text-xs tabular-nums text-muted-foreground">{r.creadaEn.texto}</span>}
                </div>
                <ul className="flex flex-col gap-2">
                  {r.canales.map((c) => (
                    <li key={c.canal} className="flex flex-col gap-0.5 rounded-xl bg-muted/40 px-3 py-2 text-xs">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{etiquetaCanal[c.canal]}</span>
                        <ToneBadge tone={tono(c.estado)}>{etiquetaEstadoEnvio[c.estado]}</ToneBadge>
                        <span className="tabular-nums text-muted-foreground">
                          {c.intentos} {c.intentos === 1 ? "intento" : "intentos"}
                        </span>
                      </span>
                      <span className="tabular-nums text-muted-foreground">Último intento: {c.ultimoIntentoEn?.texto ?? "—"}</span>
                      {c.siguienteIntentoEn && <span className="tabular-nums text-muted-foreground">Siguiente intento: {c.siguienteIntentoEn.texto}</span>}
                      {c.error && (
                        <span className="break-words text-destructive" title={c.error}>
                          Error: {errorCorto(c.error)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(paginas > 1 || p.pagina > 1) && (
        <nav aria-label="Paginación del historial" className="flex flex-wrap items-center justify-between gap-3">
          {p.pagina > 1 ? (
            <Button variant="outline" className="min-h-11" render={<Link href={hrefHistorial(filtro, p.pagina - 1)} />}>
              <ChevronLeft data-icon="inline-start" />
              Anterior
            </Button>
          ) : (
            <Button variant="outline" className="min-h-11" disabled>
              <ChevronLeft data-icon="inline-start" />
              Anterior
            </Button>
          )}
          <span className="text-sm tabular-nums">
            {textoPagina(p.pagina, p.total, p.tamano)}
          </span>
          {p.pagina < paginas ? (
            <Button variant="outline" className="min-h-11" render={<Link href={hrefHistorial(filtro, p.pagina + 1)} />}>
              Siguiente
              <ChevronRight data-icon="inline-end" />
            </Button>
          ) : (
            <Button variant="outline" className="min-h-11" disabled>
              Siguiente
              <ChevronRight data-icon="inline-end" />
            </Button>
          )}
        </nav>
      )}
    </div>
  )
}
