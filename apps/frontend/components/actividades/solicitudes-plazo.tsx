"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { CalendarClock } from "lucide-react"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useDialogos } from "@/components/actividades/comunes"
import { DialogoResolverPlazo } from "@/components/actividades/dialogos-plazos"
import { SolicitudPlazoItem } from "@/components/actividades/plazos-actividad"
import { ESTADOS_SOLICITUD, etiquetaEstadoSolicitud, tituloDeSolicitud, type EstadoSolicitudPlazoApi, type SolicitudPlazoApi } from "@/lib/actividades/plazos"

type Filtro = EstadoSolicitudPlazoApi | "todas"
const OPCIONES: { value: Filtro; label: string }[] = [{ value: "pendiente", label: etiquetaEstadoSolicitud.pendiente }, ...ESTADOS_SOLICITUD.filter((e) => e !== "pendiente").map((e) => ({ value: e, label: etiquetaEstadoSolicitud[e] })), { value: "todas", label: "Todas" }]

type Dialogo = { solicitud: SolicitudPlazoApi; accion: "aprobar" | "rechazar" }

/** Bandeja de «Extensiones y reaperturas»: filtro por estado (pendientes primero) y aprobar o rechazar con diálogo. */
/** El backend devuelve como máximo este número de solicitudes por consulta. */
const TOPE = 500

export function SolicitudesPlazoBandeja({ solicitudes, filtro }: { solicitudes: SolicitudPlazoApi[]; filtro: Filtro }) {
  const router = useRouter()
  const ruta = usePathname()
  const setFiltro = (f: Filtro) => router.replace(`${ruta}?estado=${f}`)
  const dlg = useDialogos<Dialogo>()
  // La lista ya llega filtrada por el backend; el resumen cuenta sobre el filtro actual.
  const filas = solicitudes
  const n = filas.length
  const resumen =
    filtro === "todas"
      ? `${n} ${n === 1 ? "solicitud" : "solicitudes"}`
      : `${n} ${n === 1 ? "solicitud" : "solicitudes"} ${etiquetaEstadoSolicitud[filtro].toLowerCase()}${n === 1 ? "" : "s"}`
  const d = dlg.d
  return (
    <div className="flex flex-col gap-4">
      <h2 ref={dlg.encabezado} tabIndex={-1} className="sr-only outline-none">
        Solicitudes de plazo
      </h2>
      <ToggleGroup variant="outline" value={[filtro]} onValueChange={(v) => v[0] && setFiltro(v[0] as Filtro)} aria-label="Filtrar por estado" className="max-w-full overflow-x-auto">
        {OPCIONES.map((o) => (
          <ToggleGroupItem key={o.value} value={o.value}>
            {o.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <p className="text-sm tabular-nums" role="status" aria-live="polite">
        {resumen}.
      </p>
      {n >= TOPE && (
        <p className="text-sm text-muted-foreground" role="note">
          Se muestran las {TOPE} más {filtro === "pendiente" ? "antiguas" : "recientes"}; hay más solicitudes con este estado. Filtra por otro estado o resuelve las visibles para ver el resto.
        </p>
      )}
      {filas.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarClock />
            </EmptyMedia>
            <EmptyTitle>{filtro === "pendiente" ? "No hay solicitudes pendientes" : "No hay solicitudes con este estado"}</EmptyTitle>
            <EmptyDescription>Cuando un tutor pida más plazo para una actividad o una evaluación, aparecerá aquí.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul aria-label="Solicitudes de plazo" className="flex min-w-0 flex-col divide-y rounded-tarjeta esmerilado">
          {filas.map((s) => (
            <SolicitudPlazoItem
              key={s.id}
              s={s}
              acciones={{ onAprobar: (x) => dlg.abrir({ solicitud: x, accion: "aprobar" }), onRechazar: (x) => dlg.abrir({ solicitud: x, accion: "rechazar" }) }}
              conActividad={
                <p className="text-sm break-words">
                  <Link
                    href={`/cursos/${encodeURIComponent(s.curso.id)}/${s.evaluacion ? `evaluaciones/${encodeURIComponent(s.evaluacion.id)}` : `actividades/${encodeURIComponent(s.actividad?.id ?? "")}`}`}
                    className="rounded-sm font-medium underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:underline focus-visible:outline-none"
                  >
                    {tituloDeSolicitud(s)}
                  </Link>
                  <span className="text-muted-foreground">
                    {" "}
                    · {s.evaluacion ? "Evaluación · " : ""}{s.asignatura.nombre} · {s.curso.nombre}
                  </span>
                </p>
              }
            />
          ))}
        </ul>
      )}
      <Dialog open={dlg.abierto} onOpenChange={(o) => !o && dlg.cerrar()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" finalFocus={dlg.enfocarFinal}>
          {d && <DialogoResolverPlazo key={dlg.ultimo?.n} solicitud={d.solicitud} accion={d.accion} onCerrar={dlg.cerrar} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}
