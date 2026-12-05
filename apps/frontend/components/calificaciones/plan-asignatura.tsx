"use client"

import { useState } from "react"
import { AlertTriangle, CheckCircle2, Info, ListChecks, Pencil, Scale, Trash2 } from "lucide-react"
import { Lock } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToneBadge } from "@/components/status/status-badge"
import { ConfirmarCambio, type Confirmacion } from "@/components/institucional/comun"
import { retirarPonderacionAction } from "@/lib/calificaciones/actions"
import {
  avisoSoloLecturaCierre,
  AVISO_LIBERADOS,
  AVISO_SIN_PONDERAR,
  ETIQUETA_TIPO,
  congelacionAsignatura,
  etiquetaEstadoElemento,
  hayLiberadosPendientes,
  motivoObligatorio,
  planConLiberadosPendientes,
  porcentaje,
  textoPuntosApi,
  textoXdeY,
  type CategoriaPlanApi,
  type HistorialCierresApi,
  type ElementoApi,
  type PonderacionApi,
  type SinPonderarApi,
  type VistaCalculoApi,
  type VistaPlanApi,
} from "@/lib/calificaciones/tipos"
import { CalificacionesProvisionales } from "./calificaciones-provisionales"
import { HistorialCierres } from "./historial-cierres"
import { DialogoPlantillaPlan } from "./dialogo-plantilla-plan"
import { DialogoPonderacion, type EstadoDialogoPonderacion } from "./dialogo-ponderacion"

export type ModoPlan = "tutor" | "admin"

/** Plan de calificación de una asignatura (§12.2): el tutor pondera; el administrador consulta y asigna la plantilla (D-264). */
export function PlanAsignatura({
  vista,
  modo,
  calculo = null,
  errorCalculo,
  historial = null,
  errorHistorial,
}: {
  vista: VistaPlanApi
  modo: ModoPlan
  calculo?: VistaCalculoApi | null
  errorCalculo?: string
  historial?: HistorialCierresApi | null
  errorHistorial?: string
}) {
  const { plan, asignatura } = vista
  // Con el cierre vigente (cerrado o publicado) no se pondera ni se cambia la plantilla (D-166).
  // Si no se pudo cargar ni el cálculo ni el historial no se sabe si hay cierre: se bloquean las acciones (I5).
  const congelacion = congelacionAsignatura(calculo?.cierreVigente ?? null, historial, calculo !== null)
  const congelada = congelacion.estado === "congelada"
  const sinEstadoDeCierre = congelacion.estado === "desconocida"
  const permisos = congelada || sinEstadoDeCierre ? { ...vista.permisos, ponderar: false, cambiarPlantilla: false } : vista.permisos
  const [plantilla, setPlantilla] = useState(false)
  const [ponderando, setPonderando] = useState<EstadoDialogoPonderacion | null>(null)
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null)
  const sinPonderaciones = !plan || plan.categorias.every((c) => c.ponderaciones.length === 0)
  const puedeElegirPlantilla = permisos.cambiarPlantilla && vista.plantillasDisponibles.length > 0 && sinPonderaciones

  function retirar(p: PonderacionApi) {
    const obligatorio = motivoObligatorio(p)
    setConfirmacion({
      titulo: `¿Retirar la ponderación de «${p.elemento.titulo}»?`,
      descripcion: obligatorio
        ? "El elemento tiene calificaciones publicadas: el motivo es obligatorio (D-272). Los puntos quedan disponibles en la categoría."
        : "Los puntos quedan disponibles en la categoría y el elemento pasa a «sin ponderar», donde no cuenta para la calificación.",
      accion: "Retirar",
      destructiva: true,
      motivo: obligatorio ? "obligatorio" : "opcional",
      exito: "Ponderación retirada",
      alConfirmar: (motivo) => retirarPonderacionAction(asignatura.id, p.id, motivo, obligatorio),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {congelada && modo === "tutor" && (
        <Alert role="status">
          <Lock />
          <AlertDescription>{avisoSoloLecturaCierre(congelacion.cierre ? { estado: congelacion.cierre } : null)}</AlertDescription>
        </Alert>
      )}
      {sinEstadoDeCierre && (
        <Alert role="status">
          <AlertTriangle />
          <AlertDescription>No se pudo comprobar si las calificaciones de la asignatura están cerradas, así que no se puede ponderar ni cambiar la plantilla. Recarga la página para intentarlo de nuevo.</AlertDescription>
        </Alert>
      )}
      {!permisos.ponderar && !(modo === "tutor" && permisos.cambiarPlantilla) && !congelada && !sinEstadoDeCierre && (
        <Alert>
          <Info />
          <AlertDescription>
            {modo === "admin"
              ? "Solo consulta: las ponderaciones las gestiona el tutor de la asignatura. Aquí puedes asignar la plantilla (D-264)."
              : "Solo lectura: con el estado actual del curso no se puede cambiar el plan."}
          </AlertDescription>
        </Alert>
      )}

      {!plan ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Scale className="size-4 shrink-0" aria-hidden />
              <h2>Sin plan de calificación</h2>
            </CardTitle>
            <CardDescription>La asignatura todavía no tiene una plantilla institucional. Con una plantilla asignada se pueden ponderar sus actividades y evaluaciones.</CardDescription>
          </CardHeader>
          <CardContent>
            {puedeElegirPlantilla ? (
              <Button className="min-h-11" onClick={() => setPlantilla(true)}>
                Asignar plantilla
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">{permisos.cambiarPlantilla ? "No hay plantillas activas disponibles. Pide al administrador que active una." : "No tienes permiso para asignar la plantilla."}</p>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <h2 className="break-words">{plan.plantilla.nombre}</h2>
                <EstadoPlan completo={plan.completo} />
              </CardTitle>
              <CardDescription>
                Plantilla versión {plan.versionPlantilla}
                {plan.versionPlantilla !== plan.plantilla.versionActual ? ` (la plantilla ya va por la versión ${plan.plantilla.versionActual}; este plan conserva su copia, D-263)` : ""}.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <Medidor etiqueta="Puntos ponderados del plan" usados={plan.usados} total={plan.totalPuntos} />
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Dato etiqueta="Disponibles" valor={textoPuntosApi(plan.disponibles)} />
                <Dato etiqueta="Liberados" valor={textoPuntosApi(plan.liberados)} />
              </dl>
              {puedeElegirPlantilla && (
                <Button variant="outline" className="min-h-11 self-start" onClick={() => setPlantilla(true)}>
                  Cambiar plantilla
                </Button>
              )}
            </CardContent>
          </Card>

          {planConLiberadosPendientes(plan) && (
            <Alert role="status">
              <AlertTriangle />
              <AlertTitle>Puntos liberados pendientes</AlertTitle>
              <AlertDescription>{AVISO_LIBERADOS}</AlertDescription>
            </Alert>
          )}

          {plan.categorias.map((c) => (
            <Categoria key={c.id} categoria={c} puedePonderar={permisos.ponderar} onEditar={(p) => setPonderando({ tipo: "editar", ponderacion: p })} onRetirar={retirar} />
          ))}
        </>
      )}

      <SinPonderar elementos={vista.elementosSinPonderar} hayPlan={Boolean(plan)} puedePonderar={permisos.ponderar} onPonderar={(e) => setPonderando({ tipo: "ponderar", elemento: e })} />

      {plantilla && <DialogoPlantillaPlan key="plantilla" modo={modo} asignaturaId={asignatura.id} plantillas={vista.plantillasDisponibles} actualId={plan?.plantilla.id ?? null} onClose={() => setPlantilla(false)} />}
      {ponderando && plan && <DialogoPonderacion key={ponderando.tipo === "editar" ? ponderando.ponderacion.id : ponderando.elemento.id} asignaturaId={asignatura.id} categorias={plan.categorias} estado={ponderando} onClose={() => setPonderando(null)} />}
      <CalificacionesProvisionales calculo={calculo} error={errorCalculo} modo={modo} historial={historial} />
      <HistorialCierres historial={historial} error={errorHistorial} />
      <ConfirmarCambio confirmacion={confirmacion} onClose={() => setConfirmacion(null)} />
    </div>
  )
}

export function EstadoPlan({ completo }: { completo: boolean }) {
  return completo ? (
    <ToneBadge tone="success">
      <CheckCircle2 aria-hidden /> Plan completo
    </ToneBadge>
  ) : (
    <ToneBadge tone="warning">
      <AlertTriangle aria-hidden /> Plan incompleto
    </ToneBadge>
  )
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm font-medium tabular-nums">{valor} puntos</dd>
    </div>
  )
}

/** Barra con «X de Y puntos»: el valor también va en texto y como `role="meter"`, no solo en color. */
function Medidor({ etiqueta, usados, total }: { etiqueta: string; usados: string; total: string }) {
  const pct = porcentaje(usados, total)
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-medium tabular-nums">{textoXdeY(usados, total)}</p>
      <div
        role="meter"
        aria-label={etiqueta}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={textoXdeY(usados, total)}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

function Categoria({ categoria: c, puedePonderar, onEditar, onRetirar }: { categoria: CategoriaPlanApi; puedePonderar: boolean; onEditar: (p: PonderacionApi) => void; onRetirar: (p: PonderacionApi) => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="break-words">
          <h3>{c.nombre}</h3>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Medidor etiqueta={`Puntos ponderados de ${c.nombre}`} usados={c.usados} total={c.puntos} />
        <dl className="grid grid-cols-2 gap-3">
          <Dato etiqueta="Disponibles" valor={textoPuntosApi(c.disponibles)} />
          <Dato etiqueta="Liberados" valor={textoPuntosApi(c.liberados)} />
        </dl>
        {hayLiberadosPendientes(c) && (
          <p role="status" className="flex items-start gap-2 text-sm text-warning-foreground dark:text-warning">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {textoPuntosApi(c.liberadosPendientes)} puntos liberados sin reasignar. {AVISO_LIBERADOS}
            </span>
          </p>
        )}
        {c.ponderaciones.length === 0 ? (
          <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Esta categoría todavía no tiene elementos ponderados.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg border">
            {c.ponderaciones.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 p-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm font-medium break-words">{p.elemento.titulo}</span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span>{ETIQUETA_TIPO[p.elemento.tipo]}</span>
                    <span aria-hidden>·</span>
                    <span>{etiquetaEstadoElemento(p.elemento.estado)}</span>
                    <span aria-hidden>·</span>
                    <span className="font-medium tabular-nums text-foreground">{textoPuntosApi(p.puntos)} puntos</span>
                    <InsigniasElemento elemento={p.elemento} liberada={p.liberada} />
                  </span>
                </div>
                {puedePonderar && !p.liberada && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" className="min-h-11" disabled={p.elemento.invalidada} aria-label={`Editar los puntos de ${p.elemento.titulo}`} onClick={() => onEditar(p)}>
                      <Pencil data-icon="inline-start" />
                      Editar
                    </Button>
                    <Button size="sm" variant="ghost" className="min-h-11" aria-label={`Retirar la ponderación de ${p.elemento.titulo}`} onClick={() => onRetirar(p)}>
                      <Trash2 data-icon="inline-start" />
                      Retirar
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function InsigniasElemento({ elemento, liberada }: { elemento: ElementoApi; liberada: boolean }) {
  return (
    <>
      {elemento.invalidada && <ToneBadge tone="danger">Invalidada</ToneBadge>}
      {liberada && <ToneBadge tone="warning">Liberada</ToneBadge>}
      {elemento.calificacionesPublicadas && <ToneBadge tone="info">Calificaciones publicadas</ToneBadge>}
    </>
  )
}

function SinPonderar({ elementos, hayPlan, puedePonderar, onPonderar }: { elementos: SinPonderarApi[]; hayPlan: boolean; puedePonderar: boolean; onPonderar: (e: SinPonderarApi) => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="size-4 shrink-0" aria-hidden />
          <h3>Elementos sin ponderar</h3>
        </CardTitle>
        <CardDescription>{AVISO_SIN_PONDERAR}</CardDescription>
      </CardHeader>
      <CardContent>
        {elementos.length === 0 ? (
          <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">No hay actividades ni evaluaciones sin ponderar.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg border">
            {elementos.map((e) => (
              <li key={`${e.tipo}-${e.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm font-medium break-words">{e.titulo}</span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span>{ETIQUETA_TIPO[e.tipo]}</span>
                    <span aria-hidden>·</span>
                    <span>{etiquetaEstadoElemento(e.estado)}</span>
                    <InsigniasElemento elemento={e} liberada={false} />
                    {e.propuesta && <span>Propuesta: {textoPuntosApi(e.propuesta.puntos)} puntos en «{e.propuesta.categoria}»</span>}
                  </span>
                </div>
                {puedePonderar && hayPlan && (
                  <Button size="sm" variant="outline" className="min-h-11" aria-label={`Ponderar ${e.titulo}`} onClick={() => onPonderar(e)}>
                    <Scale data-icon="inline-start" />
                    Ponderar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
