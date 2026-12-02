"use client"

import { useMemo, useState } from "react"
import { Copy, Eye, Megaphone, MoreHorizontal, Pencil, Plus, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { ToneBadge } from "@/components/status/status-badge"
import { coincide, useAccion } from "@/components/institucional/comun"
import { duplicarConvocatoriaAction, guardarConvocatoriaAction } from "@/lib/convocatorias/actions"
import {
  bloqueos,
  etiquetaEstadoConvocatoria,
  tonoEstadoConvocatoria,
  type ConvocatoriaApi,
  type EstadoConvocatoriaApi,
  type TipoDocumento,
} from "@/lib/convocatorias/tipos"
import { formatDate } from "@/lib/format"
import type { Programa } from "@/lib/institucional/tipos"
import { ConvocatoriaPanel } from "./convocatoria-panel"

export function EstadoConvocatoriaBadge({ estado }: { estado: EstadoConvocatoriaApi }) {
  return <ToneBadge tone={tonoEstadoConvocatoria[estado]}>{etiquetaEstadoConvocatoria[estado]}</ToneBadge>
}

export const rangoFechas = (desde: string | null, hasta: string | null) =>
  desde && hasta ? `${formatDate(desde)} – ${formatDate(hasta)}` : "Sin definir"

const estadosFiltro = [
  { label: "Todos los estados", value: "todos" },
  ...(Object.keys(etiquetaEstadoConvocatoria) as EstadoConvocatoriaApi[]).map((e) => ({ label: etiquetaEstadoConvocatoria[e], value: e })),
]

export function ConvocatoriasTabla({
  convocatorias,
  programas,
  tiposDocumento,
  esAdmin,
}: {
  convocatorias: ConvocatoriaApi[]
  /** Programas en los que se pueden crear convocatorias: todos (administrador) o los asignados (coordinador). */
  programas: Programa[]
  tiposDocumento: TipoDocumento[]
  esAdmin: boolean
}) {
  const [busqueda, setBusqueda] = useState("")
  const [estado, setEstado] = useState("todos")
  const [programa, setPrograma] = useState("todos")
  const [editando, setEditando] = useState<ConvocatoriaApi | "nueva" | null>(null)
  const [abiertaId, setAbiertaId] = useState<string | null>(null)
  const { ejecutar } = useAccion()

  const programaItems = [{ label: "Todos los programas", value: "todos" }, ...programas.map((p) => ({ label: p.nombre, value: p.id }))]
  const filas = useMemo(
    () =>
      convocatorias.filter(
        (c) =>
          (estado === "todos" || c.estado === estado) &&
          (programa === "todos" || c.programa.id === programa) &&
          coincide(busqueda, c.nombre, c.programa.nombre, c.programa.codigo),
      ),
    [convocatorias, busqueda, estado, programa],
  )
  // El panel muestra siempre la versión más reciente tras refrescar los datos.
  const abierta = convocatorias.find((c) => c.id === abiertaId) ?? null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <InputGroup className="xl:max-w-xs">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre o programa"
            aria-label="Buscar convocatorias"
          />
        </InputGroup>
        <Select items={estadosFiltro} value={estado} onValueChange={(v) => setEstado((v as string) ?? "todos")}>
          <SelectTrigger className="w-full xl:w-48" aria-label="Filtrar por estado">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {estadosFiltro.map((e) => (
                <SelectItem key={e.value} value={e.value}>
                  {e.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {programas.length > 1 && (
          <Select items={programaItems} value={programa} onValueChange={(v) => setPrograma((v as string) ?? "todos")}>
            <SelectTrigger className="w-full xl:w-72" aria-label="Filtrar por programa">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {programaItems.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
        <div className="xl:ml-auto">
          <Button onClick={() => setEditando("nueva")} disabled={programas.length === 0}>
            <Plus data-icon="inline-start" />
            Nueva convocatoria
          </Button>
        </div>
      </div>

      <Card className="py-0">
        {filas.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Megaphone />
              </EmptyMedia>
              <EmptyTitle>{convocatorias.length ? "No hay convocatorias con estos filtros" : "Todavía no hay convocatorias"}</EmptyTitle>
              <EmptyDescription>
                {esAdmin ? "Crea una convocatoria para un programa y un período asociados." : "Solo ves las convocatorias de los programas que coordinas."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Convocatoria</TableHead>
                <TableHead>Postulaciones</TableHead>
                <TableHead className="text-right">Cupos</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="w-12 pr-4">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((c) => {
                const editable = bloqueos(c.estado).editable
                return (
                  <TableRow key={c.id} className="cursor-pointer" onClick={() => setAbiertaId(c.id)}>
                    <TableCell className="pl-4">
                      <div className="flex min-w-0 flex-col">
                        <span className="font-medium">{c.nombre}</span>
                        <span className="text-xs text-muted-foreground">
                          {c.programa.codigo} · {c.periodo.nombre}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground tabular-nums">
                      {rangoFechas(c.aperturaPostulaciones, c.cierrePostulaciones)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{c.cupos}</TableCell>
                    <TableCell>
                      <EstadoConvocatoriaBadge estado={c.estado} />
                    </TableCell>
                    <TableCell className="pr-4" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Acciones para ${c.nombre}`} />}>
                          <MoreHorizontal />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuGroup>
                            <DropdownMenuItem onClick={() => setAbiertaId(c.id)}>
                              <Eye />
                              Detalle, requisitos y estado
                            </DropdownMenuItem>
                            {editable && (
                              <DropdownMenuItem onClick={() => setEditando(c)}>
                                <Pencil />
                                Editar datos
                              </DropdownMenuItem>
                            )}
                            {esAdmin && (
                              <DropdownMenuItem onClick={() => ejecutar(() => duplicarConvocatoriaAction(c.id), "Convocatoria duplicada en Borrador")}>
                                <Copy />
                                Duplicar
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">
        Mostrando {filas.length} de {convocatorias.length} convocatorias. La apertura y el paso a Preparación ocurren solos en las fechas de
        postulación (hora de Ecuador).
        {esAdmin && " Duplicar una convocatoria también copia la estructura de su curso (módulos y asignaturas)."}
      </p>

      <ConvocatoriaDialog convocatoria={editando} programas={programas} onClose={() => setEditando(null)} />
      <ConvocatoriaPanel
        convocatoria={abierta}
        tiposDocumento={tiposDocumento}
        esAdmin={esAdmin}
        onEditar={(c) => setEditando(c)}
        onClose={() => setAbiertaId(null)}
      />
    </div>
  )
}

function ConvocatoriaDialog({
  convocatoria,
  programas,
  onClose,
}: {
  convocatoria: ConvocatoriaApi | "nueva" | null
  programas: Programa[]
  onClose: () => void
}) {
  const actual = convocatoria && convocatoria !== "nueva" ? convocatoria : null
  const [ocupado, setOcupado] = useState(false)
  return (
    <Dialog open={Boolean(convocatoria)} onOpenChange={(o) => !o && !ocupado && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{actual ? "Editar convocatoria" : "Nueva convocatoria"}</DialogTitle>
          <DialogDescription>
            {actual
              ? "Según el estado, algunos datos ya no se pueden cambiar. Los cambios quedan en la auditoría."
              : "Nace en Borrador. Las fechas se pueden completar después, antes de programarla."}
          </DialogDescription>
        </DialogHeader>
        {convocatoria && (
          <FormularioConvocatoria key={actual?.id ?? "nueva"} actual={actual} programas={programas} onClose={onClose} onOcupado={setOcupado} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function FormularioConvocatoria({
  actual,
  programas,
  onClose,
  onOcupado,
}: {
  actual: ConvocatoriaApi | null
  programas: Programa[]
  onClose: () => void
  onOcupado: (v: boolean) => void
}) {
  const { pendiente, ejecutar } = useAccion()
  const b = bloqueos(actual?.estado ?? "borrador")
  const [programaId, setProgramaId] = useState<string | null>(actual?.programa.id ?? null)
  const [periodoId, setPeriodoId] = useState<string | null>(actual?.periodo.id ?? null)

  // Para crear: solo programas activos; al editar se conserva el que ya tiene.
  const programaOpciones = programas
    .filter((p) => p.estado === "activo" || p.id === actual?.programa.id)
    .map((p) => ({ label: `${p.nombre} (${p.codigo})`, value: p.id }))
  const elegido = programas.find((p) => p.id === programaId)
  const periodos = elegido?.periodos ?? (actual ? [actual.periodo] : [])
  const periodoOpciones = periodos
    .filter((pe) => pe.estado === "activo" || pe.id === actual?.periodo.id)
    .map((pe) => ({ label: `${pe.nombre} (${formatDate(pe.fechaInicio)} – ${formatDate(pe.fechaFin)})`, value: pe.id }))
  const periodo = periodos.find((pe) => pe.id === periodoId)

  return (
    <form
      className="flex flex-col gap-5"
      action={(datos) => {
        onOcupado(true)
        ejecutar(
          () => guardarConvocatoriaAction(actual?.id, datos).finally(() => onOcupado(false)),
          actual ? "Convocatoria actualizada" : "Convocatoria creada en Borrador",
          onClose,
        )
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="cv-nombre">Nombre</FieldLabel>
          <Input id="cv-nombre" name="nombre" defaultValue={actual?.nombre} maxLength={200} required />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="cv-programa">Programa</FieldLabel>
            {b.programaPeriodo && <input type="hidden" name="programaId" value={programaId ?? ""} />}
            <Select
              items={programaOpciones}
              name={b.programaPeriodo ? undefined : "programaId"}
              value={programaId}
              disabled={b.programaPeriodo}
              onValueChange={(v) => {
                setProgramaId(v as string | null)
                setPeriodoId(null)
              }}
            >
              <SelectTrigger id="cv-programa" className="w-full">
                <SelectValue placeholder="Elige el programa" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {programaOpciones.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="cv-periodo">Período académico</FieldLabel>
            {b.programaPeriodo && <input type="hidden" name="periodoId" value={periodoId ?? ""} />}
            <Select
              items={periodoOpciones}
              name={b.programaPeriodo ? undefined : "periodoId"}
              value={periodoId}
              disabled={b.programaPeriodo || !programaId}
              onValueChange={(v) => setPeriodoId(v as string | null)}
            >
              <SelectTrigger id="cv-periodo" className="w-full">
                <SelectValue placeholder={programaId ? "Elige el período" : "Primero elige el programa"} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {periodoOpciones.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            {programaId && periodoOpciones.length === 0 && (
              <FieldDescription>El programa no tiene períodos activos asociados. Pídelo a la administración.</FieldDescription>
            )}
          </Field>
        </div>

        <FieldSet>
          <FieldLegend variant="label">Postulaciones</FieldLegend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="cv-apertura">Apertura</FieldLabel>
              <Input id="cv-apertura" name="aperturaPostulaciones" type="date" defaultValue={actual?.aperturaPostulaciones ?? ""} readOnly={b.apertura} />
            </Field>
            <Field>
              <FieldLabel htmlFor="cv-cierre">Cierre (último día)</FieldLabel>
              <Input id="cv-cierre" name="cierrePostulaciones" type="date" defaultValue={actual?.cierrePostulaciones ?? ""} readOnly={b.cierre} />
            </Field>
          </div>
          <FieldDescription>Se abren a las 00:00 del día de apertura y se cierran al terminar el día de cierre.</FieldDescription>
        </FieldSet>

        <FieldSet>
          <FieldLegend variant="label">Curso</FieldLegend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="cv-inicio">Inicio</FieldLabel>
              <Input
                id="cv-inicio"
                name="fechaInicio"
                type="date"
                defaultValue={actual?.fechaInicio ?? ""}
                min={periodo?.fechaInicio}
                max={periodo?.fechaFin}
                readOnly={b.inicio}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="cv-fin">Fin</FieldLabel>
              <Input id="cv-fin" name="fechaFin" type="date" defaultValue={actual?.fechaFin ?? ""} min={periodo?.fechaInicio} max={periodo?.fechaFin} />
            </Field>
          </div>
          <FieldDescription>
            {periodo
              ? `Dentro del período: ${formatDate(periodo.fechaInicio)} – ${formatDate(periodo.fechaFin)}. Las postulaciones cierran antes del inicio.`
              : "Deben quedar dentro del período elegido."}
          </FieldDescription>
        </FieldSet>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="cv-cupos">Cupos</FieldLabel>
            <Input id="cv-cupos" name="cupos" type="number" inputMode="numeric" min={1} max={10000} defaultValue={actual?.cupos} required />
          </Field>
          <Field>
            <FieldLabel htmlFor="cv-revision">Revisión adicional (días)</FieldLabel>
            <Input id="cv-revision" name="diasRevision" type="number" inputMode="numeric" min={0} max={90} defaultValue={actual?.diasRevision ?? 7} />
            <FieldDescription>Días para terminar las revisiones tras el cierre. Por defecto, 7.</FieldDescription>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="cv-descripcion">Descripción interna (opcional)</FieldLabel>
          <Textarea id="cv-descripcion" name="descripcion" defaultValue={actual?.descripcion ?? ""} maxLength={2000} />
        </Field>
        <Field>
          <FieldLabel htmlFor="cv-publica">Información pública (opcional)</FieldLabel>
          <Textarea id="cv-publica" name="informacionPublica" defaultValue={actual?.informacionPublica ?? ""} maxLength={5000} />
          <FieldDescription>Se muestra en el catálogo de convocatorias.</FieldDescription>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" disabled={pendiente} />}>Cancelar</DialogClose>
        <Button type="submit" disabled={pendiente || !programaId || !periodoId}>
          {pendiente ? "Guardando…" : "Guardar"}
        </Button>
      </DialogFooter>
    </form>
  )
}
