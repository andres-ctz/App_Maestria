import { AlertTriangle, CalendarClock, History, MessageCircle } from "lucide-react"
import { ToneBadge } from "@/components/status/status-badge"
import {
  etiquetaEstadoCompromiso,
  etiquetaMedio,
  etiquetaResultado,
  etiquetaTipo,
  nombrePersona,
  tonoEstadoCompromiso,
  type CompromisoApi,
  type RegistroApi,
} from "@/lib/seguimiento/tipos"

/** Estado del compromiso y, aparte, «Vencido»: se dice con texto e icono, no solo con color (D-281). */
export function InsigniasCompromiso({ compromiso: c }: { compromiso: Pick<CompromisoApi, "estado" | "vencido"> }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <ToneBadge tone={tonoEstadoCompromiso[c.estado]}>{etiquetaEstadoCompromiso[c.estado]}</ToneBadge>
      {c.vencido && (
        <ToneBadge tone="danger">
          <AlertTriangle aria-hidden />
          Vencido
        </ToneBadge>
      )}
    </span>
  )
}

const persona = (p: { nombres: string; apellidos: string } | null) => (p ? nombrePersona(p) || "Persona desconocida" : "Persona desconocida")

function lineaDeRegistro(r: RegistroApi): string {
  return [etiquetaTipo[r.tipo], r.medio && etiquetaMedio[r.medio], r.resultado && etiquetaResultado[r.resultado]].filter(Boolean).join(" · ")
}

/**
 * Bitácora: más reciente primero. Los registros anulados no se borran (D-280): quedan plegados, con su motivo y el
 * enlace al registro que los reemplaza.
 */
export function ListaRegistros({ registros, mostrarAutor = true, acciones, vacio }: { registros: RegistroApi[]; mostrarAutor?: boolean; acciones?: (r: RegistroApi) => React.ReactNode; vacio: string }) {
  if (registros.length === 0) return <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{vacio}</p>
  return (
    <ol className="flex flex-col gap-3" aria-label="Bitácora de seguimiento">
      {registros.map((r) => (
        <li key={r.id} id={`registro-${r.id}`} className="scroll-mt-20 rounded-lg border p-3">
          {r.anulacion ? (
            <details>
              <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <ToneBadge tone="neutral">Anulado</ToneBadge>
                <span className="line-through">{lineaDeRegistro(r)}</span>
                <span>· {r.fechaContacto.texto}</span>
              </summary>
              <div className="flex flex-col gap-2 pt-2 text-sm">
                <p className="break-words whitespace-pre-line text-muted-foreground line-through">{r.descripcion}</p>
                <p>
                  <span className="font-medium">Motivo de la anulación:</span> {r.anulacion.motivo || "Sin motivo"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Anulado por {persona(r.anulacion.anuladoPor)}
                  {r.anulacion.anuladoEn && ` el ${r.anulacion.anuladoEn.texto}`}
                </p>
                {r.reemplazadoPorId && (
                  <a href={`#registro-${r.reemplazadoPorId}`} className="inline-flex min-h-11 items-center self-start text-sm underline underline-offset-4">
                    Ver el registro que lo reemplaza
                  </a>
                )}
              </div>
            </details>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <MessageCircle className="size-4 text-muted-foreground" aria-hidden />
                <span className="font-medium">{lineaDeRegistro(r)}</span>
                <span className="text-muted-foreground">· {r.fechaContacto.texto}</span>
              </div>
              <p className="text-sm break-words whitespace-pre-line">{r.descripcion}</p>
              <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                {r.asignatura && <span>Asignatura: {r.asignatura.nombre}</span>}
                {mostrarAutor && r.autor && <span>Autor: {persona(r.autor)}</span>}
                {r.reemplazaAId && (
                  <a href={`#registro-${r.reemplazaAId}`} className="underline underline-offset-4">
                    Reemplaza a un registro anulado
                  </a>
                )}
              </p>
              {acciones?.(r)}
            </div>
          )}
        </li>
      ))}
    </ol>
  )
}

/** Compromisos con su estado, el vencimiento y un historial plegable de cambios. */
export function ListaCompromisos({ compromisos, mostrarAutor = true, acciones, vacio }: { compromisos: CompromisoApi[]; mostrarAutor?: boolean; acciones?: (c: CompromisoApi) => React.ReactNode; vacio: string }) {
  if (compromisos.length === 0) return <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{vacio}</p>
  return (
    <ul className="flex flex-col gap-3" aria-label="Compromisos">
      {compromisos.map((c) => (
        <li key={c.id} className={c.vencido ? "rounded-lg border border-destructive/60 p-3" : "rounded-lg border p-3"}>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <InsigniasCompromiso compromiso={c} />
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <CalendarClock className="size-4" aria-hidden />
                Fecha límite: {c.fechaLimite.texto}
              </span>
            </div>
            <p className="text-sm break-words whitespace-pre-line">{c.descripcion}</p>
            {mostrarAutor && c.autor && <p className="text-xs text-muted-foreground">Creado por {persona(c.autor)}</p>}
            {c.historial.length > 0 && (
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 text-sm text-muted-foreground">
                  <History className="size-4" aria-hidden />
                  Historial de cambios ({c.historial.length})
                </summary>
                <ol className="flex flex-col gap-2 border-l pl-4 text-sm">
                  {c.historial.map((h, i) => (
                    <li key={i}>
                      <span className="font-medium">
                        {etiquetaEstadoCompromiso[h.estadoAnterior]} a {etiquetaEstadoCompromiso[h.estadoNuevo].toLowerCase()}
                      </span>
                      <span className="text-muted-foreground"> · {h.creadoEn.texto}</span>
                      {h.actor && mostrarAutor && <span className="text-muted-foreground"> · {persona(h.actor)}</span>}
                      {h.motivo && <p className="break-words whitespace-pre-line text-muted-foreground">Motivo: {h.motivo}</p>}
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {acciones?.(c)}
          </div>
        </li>
      ))}
    </ul>
  )
}
