"use client"

import { useRef, useState } from "react"
import { Ban, CalendarClock, CirclePause, CirclePlay, FilePlus2, Flag, Pencil, PlayCircle, X } from "lucide-react"
import Link from "next/link"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { ConfirmarCambio, useAccion, type Confirmacion } from "@/components/institucional/comun"
import {
  agregarRequisitoAction,
  cambiarEstadoConvocatoriaAction,
  informacionInstitucionPendienteAction,
  editarRequisitoAction,
  quitarRequisitoAction,
} from "@/lib/convocatorias/actions"
import {
  bloqueos,
  etiquetaEstadoConvocatoria,
  type ConvocatoriaApi,
  type Requisito,
  type TipoDocumento,
  type Transicion,
} from "@/lib/convocatorias/tipos"
import { etiquetaModalidad } from "@/lib/institucional/tipos"
import { DocumentosConvocatoria } from "./documentos-convocatoria"
import { EstadoConvocatoriaBadge, rangoFechas } from "./convocatorias-tabla"

/** Detalle de la convocatoria: datos, requisitos (§6.2), documentos (§5.3) y cambios de estado (D-026, D-036). */
export function ConvocatoriaPanel({
  convocatoria,
  tiposDocumento,
  esAdmin,
  onEditar,
  onClose,
}: {
  convocatoria: ConvocatoriaApi | null
  tiposDocumento: TipoDocumento[]
  esAdmin: boolean
  onEditar: (c: ConvocatoriaApi) => void
  onClose: () => void
}) {
  // El foco inicial va al título de la hoja, no al interruptor «Ver archivados» ni al primer botón de transición.
  const titulo = useRef<HTMLHeadingElement>(null)
  return (
    <Sheet open={Boolean(convocatoria)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl" initialFocus={titulo}>
        {convocatoria && <Contenido c={convocatoria} tiposDocumento={tiposDocumento} esAdmin={esAdmin} onEditar={onEditar} titulo={titulo} />}
      </SheetContent>
    </Sheet>
  )
}

interface Accion {
  transicion: Transicion
  etiqueta: string
  icono: React.ReactNode
  destructiva?: boolean
  principal?: boolean
}

/** Botones de estado según el estado actual y el rol. El backend aplica las mismas reglas. */
function acciones(c: ConvocatoriaApi, esAdmin: boolean): Accion[] {
  const lista: Accion[] = []
  const e = c.estado
  if (e === "borrador") lista.push({ transicion: "programar", etiqueta: "Programar", icono: <CalendarClock />, principal: true })
  if (e === "preparacion") lista.push({ transicion: "iniciar", etiqueta: "Iniciar curso", icono: <PlayCircle />, principal: true })
  if (e === "en_curso") lista.push({ transicion: "cerrar", etiqueta: "Cerrar convocatoria", icono: <Flag />, principal: true })
  if (esAdmin) {
    if (e === "suspendida") lista.push({ transicion: "reanudar", etiqueta: "Reanudar", icono: <CirclePlay />, principal: true })
    if (["programada", "abierta", "preparacion", "en_curso"].includes(e)) {
      lista.push({ transicion: "suspender", etiqueta: "Suspender", icono: <CirclePause />, destructiva: true })
    }
    if (e !== "cerrada" && e !== "cancelada") lista.push({ transicion: "cancelar", etiqueta: "Cancelar", icono: <Ban />, destructiva: true })
  }
  return lista
}

const textos: Record<Transicion, (c: ConvocatoriaApi) => Pick<Confirmacion, "titulo" | "descripcion" | "accion" | "exito" | "motivo">> = {
  programar: () => ({
    titulo: "¿Programar la convocatoria?",
    descripcion:
      "Se publicará en el catálogo como «Próximamente» y se abrirá sola el día de apertura. Revisa antes las fechas y los requisitos: con las postulaciones abiertas ya no se pueden cambiar.",
    accion: "Programar",
    exito: "Convocatoria programada",
    motivo: "no",
  }),
  iniciar: () => ({
    titulo: "¿Iniciar el curso?",
    descripcion: "La convocatoria pasará a En curso.",
    accion: "Iniciar",
    exito: "Convocatoria en curso",
    motivo: "no",
  }),
  cerrar: () => ({
    titulo: "¿Cerrar la convocatoria?",
    descripcion: "Pasará a Cerrada y ya no se podrá modificar. Se verá como «Cerrada» en el catálogo durante 30 días.",
    accion: "Cerrar",
    exito: "Convocatoria cerrada",
    motivo: "no",
  }),
  suspender: () => ({
    titulo: "¿Suspender la convocatoria?",
    descripcion: "Dejará de verse en el catálogo. Al reanudarla, volverá al estado en el que estaba.",
    accion: "Suspender",
    exito: "Convocatoria suspendida",
    motivo: "obligatorio",
  }),
  reanudar: (c) => ({
    titulo: "¿Reanudar la convocatoria?",
    descripcion: `Volverá a ${etiquetaEstadoConvocatoria[c.estadoAnterior ?? "programada"]}. Si sus fechas ya pasaron, avanzará al estado que le corresponde.`,
    accion: "Reanudar",
    exito: "Convocatoria reanudada",
    motivo: "opcional",
  }),
  cancelar: () => ({
    titulo: "¿Cancelar la convocatoria?",
    descripcion: "La cancelación es definitiva: no se puede deshacer y la convocatoria deja de verse en el catálogo.",
    accion: "Cancelar convocatoria",
    exito: "Convocatoria cancelada",
    motivo: "obligatorio",
  }),
}

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm tabular-nums">{children}</dd>
    </div>
  )
}

function Contenido({
  c,
  tiposDocumento,
  esAdmin,
  onEditar,
  titulo,
}: {
  c: ConvocatoriaApi
  tiposDocumento: TipoDocumento[]
  esAdmin: boolean
  onEditar: (c: ConvocatoriaApi) => void
  titulo: React.RefObject<HTMLHeadingElement | null>
}) {
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null)
  const b = bloqueos(c.estado)
  const botones = acciones(c, esAdmin)

  function cambiar(a: Accion) {
    setConfirmacion({
      ...textos[a.transicion](c),
      destructiva: a.destructiva,
      alConfirmar: (motivo) => cambiarEstadoConvocatoriaAction(c.id, a.transicion, motivo),
    })
    // D-374: aviso no bloqueante si la información institucional aún no está confirmada.
    if (a.transicion === "programar") {
      void informacionInstitucionPendienteAction()
        .then((pendiente) => {
          if (!pendiente) return
          const aviso = (
            <Alert role="status">
              <AlertDescription>
                La información institucional aún no se ha confirmado; los documentos usarán los valores predeterminados.
                {esAdmin && (
                  <>
                    {" "}
                    <Link href="/configuracion" className="font-medium underline underline-offset-2">
                      Ir a la configuración
                    </Link>
                  </>
                )}
              </AlertDescription>
            </Alert>
          )
          setConfirmacion((prev) => (prev && prev.accion === "Programar" ? { ...prev, aviso } : prev))
        })
        .catch(() => {})
    }
  }

  return (
    <>
      <SheetHeader className="border-b">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle ref={titulo} tabIndex={-1} className="outline-none">
            {c.nombre}
          </SheetTitle>
          <EstadoConvocatoriaBadge estado={c.estado} />
        </div>
        <SheetDescription>
          {c.programa.nombre} ({c.programa.codigo}) · {etiquetaModalidad[c.programa.modalidad]} · {c.periodo.nombre}
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-6 p-4">
        {(c.estado === "suspendida" || c.estado === "cancelada") && c.motivoEstado && (
          <Alert>
            <AlertTitle>{c.estado === "suspendida" ? `Suspendida desde ${etiquetaEstadoConvocatoria[c.estadoAnterior ?? "programada"]}` : "Cancelada"}</AlertTitle>
            <AlertDescription>Motivo: {c.motivoEstado}</AlertDescription>
          </Alert>
        )}

        {(botones.length > 0 || b.editable) && (
          <div className="flex flex-wrap gap-2">
            {botones.map((a) => (
              <Button key={a.transicion} variant={a.destructiva ? "outline" : a.principal ? "default" : "secondary"} onClick={() => cambiar(a)}>
                {a.icono}
                {a.etiqueta}
              </Button>
            ))}
            {b.editable && (
              <Button variant="ghost" onClick={() => onEditar(c)}>
                <Pencil data-icon="inline-start" />
                Editar datos
              </Button>
            )}
          </div>
        )}

        <dl className="grid grid-cols-2 gap-4">
          <Dato etiqueta="Postulaciones">{rangoFechas(c.aperturaPostulaciones, c.cierrePostulaciones)}</Dato>
          <Dato etiqueta="Curso">{rangoFechas(c.fechaInicio, c.fechaFin)}</Dato>
          <Dato etiqueta="Cupos">{c.cupos}</Dato>
          <Dato etiqueta="Revisión adicional al cierre">
            {c.diasRevision} {c.diasRevision === 1 ? "día" : "días"}
          </Dato>
          {c.origen && <Dato etiqueta="Duplicada de">{c.origen.nombre}</Dato>}
        </dl>

        {(c.descripcion || c.informacionPublica) && (
          <section className="flex flex-col gap-2">
            {c.descripcion && <p className="text-sm">{c.descripcion}</p>}
            {c.informacionPublica && (
              <div className="rounded-xl border p-3">
                <p className="mb-1 text-xs text-muted-foreground">Información pública</p>
                <p className="whitespace-pre-line text-sm">{c.informacionPublica}</p>
              </div>
            )}
          </section>
        )}

        <Separator />
        <Requisitos c={c} tiposDocumento={tiposDocumento} bloqueado={b.requisitos} />
        <Separator />
        <DocumentosConvocatoria convocatoriaId={c.id} soloLectura={!b.editable} />
      </div>
      <ConfirmarCambio confirmacion={confirmacion} onClose={() => setConfirmacion(null)} />
    </>
  )
}

function Requisitos({ c, tiposDocumento, bloqueado }: { c: ConvocatoriaApi; tiposDocumento: TipoDocumento[]; bloqueado: boolean }) {
  const { pendiente, ejecutar } = useAccion()
  const [tipo, setTipo] = useState<string | null>(null)
  const [obligatorio, setObligatorio] = useState(true)
  const [varios, setVarios] = useState(false)
  const [indicaciones, setIndicaciones] = useState("")

  const usados = new Set(c.requisitos.map((r) => r.tipoDocumento.id))
  const opciones = tiposDocumento.filter((t) => t.estado === "activo" && !usados.has(t.id)).map((t) => ({ label: t.nombre, value: t.id }))

  function agregar() {
    ejecutar(
      () => agregarRequisitoAction(c.id, { tipoDocumentoId: tipo ?? undefined, obligatorio, variosArchivos: varios, indicaciones }),
      "Requisito agregado",
      () => {
        setTipo(null)
        setObligatorio(true)
        setVarios(false)
        setIndicaciones("")
      },
    )
  }

  function cambiar(r: Requisito, cambio: Partial<Pick<Requisito, "obligatorio" | "variosArchivos">>) {
    ejecutar(
      () =>
        editarRequisitoAction(c.id, r.id, {
          obligatorio: cambio.obligatorio ?? r.obligatorio,
          variosArchivos: cambio.variosArchivos ?? r.variosArchivos,
          indicaciones: r.indicaciones,
        }),
      "Requisito actualizado",
    )
  }

  return (
    <section aria-labelledby="titulo-requisitos" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 id="titulo-requisitos" className="font-medium">
          Requisitos
        </h3>
        <p className="text-sm text-muted-foreground">
          {bloqueado
            ? "Con las postulaciones abiertas o después, los requisitos ya no cambian."
            : "Documentos que debe presentar cada postulante. El formulario de postulación es fijo; los requisitos se configuran aquí."}
        </p>
      </div>

      {c.requisitos.length === 0 ? (
        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Todavía no pide ningún documento.</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border">
          {c.requisitos.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium">{r.tipoDocumento.nombre}</span>
                  {r.indicaciones && <span className="text-xs text-muted-foreground">{r.indicaciones}</span>}
                </div>
                {!bloqueado && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Quitar ${r.tipoDocumento.nombre}`}
                    disabled={pendiente}
                    onClick={() => ejecutar(() => quitarRequisitoAction(c.id, r.id), "Requisito quitado")}
                  >
                    <X />
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <label className="flex items-center gap-2">
                  <Switch checked={r.obligatorio} disabled={bloqueado || pendiente} onCheckedChange={(v) => cambiar(r, { obligatorio: v })} />
                  Obligatorio
                </label>
                <label className="flex items-center gap-2">
                  <Switch checked={r.variosArchivos} disabled={bloqueado || pendiente} onCheckedChange={(v) => cambiar(r, { variosArchivos: v })} />
                  Admite varios archivos
                </label>
              </div>
            </li>
          ))}
        </ul>
      )}

      {!bloqueado && (
        <div className="flex flex-col gap-3 rounded-xl bg-muted/40 p-3">
          <Field>
            <FieldLabel htmlFor="req-tipo">Agregar documento</FieldLabel>
            <Select items={opciones} value={tipo} onValueChange={(v) => setTipo(v as string | null)}>
              <SelectTrigger id="req-tipo" className="w-full">
                <SelectValue placeholder={opciones.length ? "Elige el tipo de documento" : "No quedan tipos activos por agregar"} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {opciones.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="req-indicaciones">Indicaciones (opcional)</FieldLabel>
            <Input id="req-indicaciones" value={indicaciones} maxLength={1000} onChange={(e) => setIndicaciones(e.target.value)} />
          </Field>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <label className="flex items-center gap-2">
              <Switch checked={obligatorio} onCheckedChange={setObligatorio} />
              Obligatorio
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={varios} onCheckedChange={setVarios} />
              Admite varios archivos
            </label>
            <Button size="sm" className="ml-auto" disabled={!tipo || pendiente} onClick={agregar}>
              <FilePlus2 data-icon="inline-start" />
              Agregar
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
