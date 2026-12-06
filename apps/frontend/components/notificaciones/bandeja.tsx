"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { Bell, ChevronLeft, ChevronRight } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ToneBadge } from "@/components/status/status-badge"
import { abrirNotificacionAction } from "@/lib/notificaciones/actions"
import { EVENTO_LEIDA } from "@/lib/notificaciones/sondeo"
import { hrefBandeja, textoCategoria, textoPagina, totalPaginas, type NotificacionApi, type PaginaNotificacionesApi } from "@/lib/notificaciones/tipos"

/** Bandeja paginada. El filtro «Sin leer» y la página están en la URL: son enlaces reales. */
export function BandejaNotificaciones({ pagina: p, soloNoLeidas }: { pagina: PaginaNotificacionesApi; soloNoLeidas: boolean }) {
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [pendiente, iniciar] = useTransition()
  const paginas = totalPaginas(p.total, p.tamano)

  function abrir(n: NotificacionApi) {
    setError(null)
    setAviso(null)
    iniciar(async () => {
      const r = await abrirNotificacionAction(n.id)
      if (!r.ok) setError(r.mensaje)
      else {
        // Sin enlace no hay navegación: se avisa y se pide a la campana que baje el contador.
        setAviso("Marcada como leída.")
        window.dispatchEvent(new Event(EVENTO_LEIDA))
      }
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Filtro de notificaciones" className="flex flex-wrap gap-2">
        <Button variant={soloNoLeidas ? "outline" : "secondary"} className="min-h-11" render={<Link href={hrefBandeja(false, 1)} aria-current={soloNoLeidas ? undefined : "page"} />}>
          Todas
        </Button>
        <Button variant={soloNoLeidas ? "secondary" : "outline"} className="min-h-11" render={<Link href={hrefBandeja(true, 1)} aria-current={soloNoLeidas ? "page" : undefined} />}>
          Sin leer
        </Button>
      </nav>

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div role="status">
        {aviso && (
          <Alert>
            <AlertDescription>{aviso}</AlertDescription>
          </Alert>
        )}
      </div>

      {p.notificaciones.length === 0 && p.total > 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Bell />
            </EmptyMedia>
            <EmptyTitle>Esta página no existe</EmptyTitle>
            <EmptyDescription>Ya no hay notificaciones en la página {p.pagina}.</EmptyDescription>
          </EmptyHeader>
          <Button variant="outline" className="min-h-11" render={<Link href={hrefBandeja(soloNoLeidas, 1)} />}>
            Ir a la primera página
          </Button>
        </Empty>
      ) : p.notificaciones.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Bell />
            </EmptyMedia>
            <EmptyTitle>{soloNoLeidas ? "No tienes notificaciones sin leer" : "Aún no tienes notificaciones"}</EmptyTitle>
            <EmptyDescription>{soloNoLeidas ? "Estás al día. Cuando llegue algo nuevo aparecerá aquí." : "Cuando haya novedades sobre tus trámites o tu curso, las verás aquí."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border">
          {p.notificaciones.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                disabled={pendiente}
                onClick={() => abrir(n)}
                className="flex min-h-11 w-full flex-col gap-1 px-4 py-3 text-left outline-none first:rounded-t-xl last:rounded-b-xl hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className={n.leida ? "text-sm font-medium text-muted-foreground" : "text-sm font-semibold"}>{n.titulo}</span>
                  <ToneBadge tone={n.leida ? "neutral" : "info"}>{n.leida ? "Leída" : "Sin leer"}</ToneBadge>
                </span>
                {n.cuerpo && <span className="text-sm text-muted-foreground text-pretty">{n.cuerpo}</span>}
                <span className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                  <span>{textoCategoria(n.categoria)}</span>
                  {n.creadaEn && <span className="tabular-nums">{n.creadaEn.texto}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {(paginas > 1 || p.pagina > 1) && (
        <nav aria-label="Paginación de notificaciones" className="flex flex-wrap items-center justify-between gap-3">
          {p.pagina > 1 ? (
            <Button variant="outline" className="min-h-11" render={<Link href={hrefBandeja(soloNoLeidas, p.pagina - 1)} />}>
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
            <Button variant="outline" className="min-h-11" render={<Link href={hrefBandeja(soloNoLeidas, p.pagina + 1)} />}>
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
