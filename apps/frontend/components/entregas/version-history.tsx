import { MessageSquareQuote } from "lucide-react"
import { ToneBadge } from "@/components/status/status-badge"
import { fechaHoraLegible } from "@/lib/admisiones/tipos"
import type { VersionEntrega } from "@/lib/types"

/** Los datos de ejemplo traen fechas sin zona: se leen como hora de Ecuador y se muestran en DD/MM/AAAA HH:mm. */
export function fechaEjemplo(valor: string): string {
  return fechaHoraLegible(/[zZ]|[+-]\d{2}:\d{2}$/.test(valor) ? valor : `${valor}-05:00`)
}

/** La revisión llega en la fase B: del ejemplo solo se muestran «pendiente» y «aprobado»; el resto, como «revisada». */
export function EstadoEjemplo({ estado }: { estado: string }) {
  return estado === "pendiente" ? <ToneBadge tone="warning">Pendiente de revisión</ToneBadge> : estado === "aprobado" ? <ToneBadge tone="success">Aprobado</ToneBadge> : <ToneBadge tone="neutral">Revisada</ToneBadge>
}

export function VersionHistory({ versiones }: { versiones: VersionEntrega[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Historial de versiones</h4>
      <ol className="flex flex-col gap-2">
        {versiones.map((v) => (
          <li key={v.version} className="flex flex-col gap-2 rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">v{v.version}</span>
              <span className="min-w-0 flex-1 truncate text-sm">{v.archivo}</span>
              <EstadoEjemplo estado={v.estado} />
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {fechaEjemplo(v.fecha)} · {v.tamano}
            </span>
            {v.feedback && (
              <div className="flex gap-2 rounded-md bg-muted/50 p-2.5 text-sm">
                <MessageSquareQuote className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="flex flex-col gap-0.5">
                  <span className="text-pretty">{v.feedback}</span>
                  {v.revisor && <span className="text-xs text-muted-foreground">— {v.revisor}</span>}
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}
