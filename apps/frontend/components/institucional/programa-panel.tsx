"use client"

import { ZONA_HORARIA, LOCALE } from "@/lib/config/region"
import { useState } from "react"
import { CalendarPlus, UserPlus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { ToneBadge } from "@/components/status/status-badge"
import { formatDate } from "@/lib/format"
import {
  asignarCoordinadorAction,
  asociarPeriodoAction,
  cambiarAsignacionAction,
  quitarPeriodoAction,
} from "@/lib/institucional/actions"
import { etiquetaModalidad, type Asignacion, type CambioAsignacion, type Periodo, type Programa } from "@/lib/institucional/tipos"
import { ReasignarCoordinador } from "./reasignar-coordinador"
import { ConfirmarCambio, EstadoBadge, useAccion, type Confirmacion } from "./comun"

export interface CoordinadorDisponible {
  id: string
  nombre: string
  correo: string
}

const fechaInstante = new Intl.DateTimeFormat(LOCALE, { timeZone: ZONA_HORARIA, day: "2-digit", month: "2-digit", year: "numeric" })

const tonoAsignacion = { activa: "success", suspendida: "warning", finalizada: "neutral" } as const
const etiquetaAsignacion = { activa: "Activa", suspendida: "Suspendida", finalizada: "Finalizada" } as const

/** Detalle del programa: datos, períodos asociados (§4.4) y coordinadores (§2.4). */
export function ProgramaPanel({
  programa,
  periodos,
  coordinadores,
  puedeEditar,
  onClose,
}: {
  programa: Programa | null
  periodos: Periodo[]
  coordinadores: CoordinadorDisponible[]
  puedeEditar: boolean
  onClose: () => void
}) {
  return (
    <Sheet open={Boolean(programa)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        {programa && <Contenido programa={programa} periodos={periodos} coordinadores={coordinadores} puedeEditar={puedeEditar} />}
      </SheetContent>
    </Sheet>
  )
}

function Contenido({
  programa: p,
  periodos,
  coordinadores,
  puedeEditar,
}: {
  programa: Programa
  periodos: Periodo[]
  coordinadores: CoordinadorDisponible[]
  puedeEditar: boolean
}) {
  const { pendiente, ejecutar } = useAccion()
  const [periodoNuevo, setPeriodoNuevo] = useState<string | null>(null)
  const [coordinadorNuevo, setCoordinadorNuevo] = useState<string | null>(null)
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null)

  const disponibles = periodos
    .filter((pe) => pe.estado === "activo" && !p.periodos.some((x) => x.id === pe.id))
    .map((pe) => ({ label: `${pe.nombre} (${formatDate(pe.fechaInicio)} – ${formatDate(pe.fechaFin)})`, value: pe.id }))
  const vigentes = new Set(p.asignaciones.filter((a) => a.estado !== "finalizada").map((a) => a.coordinador.id))
  const asignables = coordinadores.filter((c) => !vigentes.has(c.id)).map((c) => ({ label: `${c.nombre} · ${c.correo}`, value: c.id }))

  function cambiarAsignacion(a: Asignacion, cambio: CambioAsignacion) {
    const nombre = `${a.coordinador.nombres} ${a.coordinador.apellidos}`
    const textos: Record<CambioAsignacion, { titulo: string; descripcion: string; accion: string; exito: string }> = {
      suspender: {
        titulo: `¿Suspender la asignación de ${nombre}?`,
        descripcion: "Dejará de ver el programa mientras esté suspendida. Se puede reactivar.",
        accion: "Suspender",
        exito: "Asignación suspendida",
      },
      reactivar: {
        titulo: `¿Reactivar la asignación de ${nombre}?`,
        descripcion: "Volverá a ver y gestionar el programa.",
        accion: "Reactivar",
        exito: "Asignación reactivada",
      },
      finalizar: {
        titulo: `¿Finalizar la asignación de ${nombre}?`,
        descripcion: "Pierde el acceso al programa. La asignación queda en el historial y no se puede reabrir; para volver a asignarle, crea una nueva.",
        accion: "Finalizar",
        exito: "Asignación finalizada",
      },
    }
    setConfirmacion({
      ...textos[cambio],
      destructiva: cambio !== "reactivar",
      motivo: "obligatorio",
      alConfirmar: (motivo) => cambiarAsignacionAction(a.id, cambio, motivo),
    })
  }

  return (
    <>
      <SheetHeader className="border-b">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle>{p.nombre}</SheetTitle>
          <EstadoBadge estado={p.estado} />
        </div>
        <SheetDescription>
          {p.codigo} · {p.facultad.nombre} · {etiquetaModalidad[p.modalidad]}
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-6 p-4">
        {(p.descripcion || p.informacionAcademica) && (
          <section className="flex flex-col gap-2">
            {p.descripcion && <p className="text-sm">{p.descripcion}</p>}
            {p.informacionAcademica && <p className="whitespace-pre-line text-sm text-muted-foreground">{p.informacionAcademica}</p>}
          </section>
        )}

        <section aria-labelledby="titulo-periodos" className="flex flex-col gap-3">
          <h3 id="titulo-periodos" className="font-medium">
            Períodos académicos
          </h3>
          {p.periodos.length === 0 ? (
            <p className="text-sm text-muted-foreground">El programa no tiene períodos asociados.</p>
          ) : (
            <ul className="flex flex-col divide-y rounded-xl border">
              {p.periodos.map((pe) => (
                <li key={pe.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{pe.nombre}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {formatDate(pe.fechaInicio)} – {formatDate(pe.fechaFin)}
                    </span>
                  </div>
                  <EstadoBadge estado={pe.estado} />
                  {puedeEditar && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Quitar ${pe.nombre}`}
                      disabled={pendiente}
                      onClick={() => ejecutar(() => quitarPeriodoAction(p.id, pe.id), "Período quitado del programa")}
                    >
                      <X />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {puedeEditar && (
            <div className="flex gap-2">
              <Select items={disponibles} value={periodoNuevo} onValueChange={(v) => setPeriodoNuevo(v as string | null)}>
                <SelectTrigger className="min-w-0 flex-1" aria-label="Período para asociar">
                  <SelectValue placeholder={disponibles.length ? "Elige un período activo" : "No hay períodos activos para asociar"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {disponibles.map((d) => (
                      <SelectItem key={d.value} value={d.value}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                disabled={!periodoNuevo || pendiente}
                onClick={() =>
                  periodoNuevo && ejecutar(() => asociarPeriodoAction(p.id, periodoNuevo), "Período asociado", () => setPeriodoNuevo(null))
                }
              >
                <CalendarPlus data-icon="inline-start" />
                Asociar
              </Button>
            </div>
          )}
        </section>

        <Separator />

        <section aria-labelledby="titulo-coordinacion" className="flex flex-col gap-3">
          <h3 id="titulo-coordinacion" className="font-medium">
            Coordinación
          </h3>
          {p.asignaciones.length === 0 ? (
            <p className="text-sm text-muted-foreground">El programa no tiene coordinadores asignados.</p>
          ) : (
            <ul className="flex flex-col divide-y rounded-xl border">
              {p.asignaciones.map((a) => (
                <li key={a.id} className="flex flex-col gap-2 px-3 py-2 text-sm">
                  <div className="flex items-start gap-3">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium">
                        {a.coordinador.nombres} {a.coordinador.apellidos}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">{a.coordinador.correo}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        Desde {fechaInstante.format(new Date(a.fechaInicio))}
                        {a.fechaFin ? ` hasta ${fechaInstante.format(new Date(a.fechaFin))}` : ""}
                        {a.motivo ? ` · ${a.motivo}` : ""}
                      </span>
                    </div>
                    <ToneBadge tone={tonoAsignacion[a.estado]}>{etiquetaAsignacion[a.estado]}</ToneBadge>
                  </div>
                  {puedeEditar && a.estado !== "finalizada" && (
                    <div className="flex flex-wrap gap-2">
                      {a.estado === "activa" ? (
                        <Button size="sm" variant="outline" aria-label={`Suspender a ${a.coordinador.nombres} ${a.coordinador.apellidos}`} onClick={() => cambiarAsignacion(a, "suspender")}>
                          Suspender
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" aria-label={`Reactivar a ${a.coordinador.nombres} ${a.coordinador.apellidos}`} onClick={() => cambiarAsignacion(a, "reactivar")}>
                          Reactivar
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" className="text-destructive" aria-label={`Finalizar la asignación de ${a.coordinador.nombres} ${a.coordinador.apellidos}`} onClick={() => cambiarAsignacion(a, "finalizar")}>
                        Finalizar
                      </Button>
                      {p.estado === "activo" && <ReasignarCoordinador asignacion={a} candidatos={asignables} />}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {puedeEditar &&
            (p.estado !== "activo" ? (
              <p className="text-sm text-muted-foreground">Activa el programa para asignarle coordinadores.</p>
            ) : (
              <div className="flex gap-2">
                <Select items={asignables} value={coordinadorNuevo} onValueChange={(v) => setCoordinadorNuevo(v as string | null)}>
                  <SelectTrigger className="min-w-0 flex-1" aria-label="Coordinador para asignar">
                    <SelectValue placeholder={asignables.length ? "Elige un coordinador" : "No hay coordinadores disponibles"} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {asignables.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  disabled={!coordinadorNuevo || pendiente}
                  onClick={() =>
                    coordinadorNuevo &&
                    ejecutar(() => asignarCoordinadorAction(p.id, coordinadorNuevo, ""), "Coordinador asignado", () => setCoordinadorNuevo(null))
                  }
                >
                  <UserPlus data-icon="inline-start" />
                  Asignar
                </Button>
              </div>
            ))}
          {puedeEditar && (
            <p className="text-xs text-muted-foreground">
              Solo aparecen las cuentas activas con el rol de coordinador. Cada cambio queda en la auditoría.
            </p>
          )}
        </section>
      </div>
      <ConfirmarCambio confirmacion={confirmacion} onClose={() => setConfirmacion(null)} />
    </>
  )
}
