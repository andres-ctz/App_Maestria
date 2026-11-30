"use client"

import { useMemo, useState } from "react"
import { GraduationCap, MoreHorizontal, Pencil, Plus, Power, PowerOff, Settings2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { cambiarEstadoAction, guardarProgramaAction } from "@/lib/institucional/actions"
import { etiquetaModalidad, etiquetaUnidad, type Facultad, type Periodo, type Programa } from "@/lib/institucional/tipos"
import { ConfirmarCambio, EstadoBadge, FiltrosCatalogo, coincide, useAccion, type Confirmacion } from "./comun"
import { ProgramaPanel, type CoordinadorDisponible } from "./programa-panel"

export function duracionTexto(p: Programa): string {
  if (!p.duracion) return "—"
  const [singular, plural] = etiquetaUnidad[p.duracion.unidad]
  return `${p.duracion.valor} ${p.duracion.valor === 1 ? singular : plural}`
}

export function ProgramasTabla({
  programas,
  facultades,
  periodos,
  coordinadores,
  puedeEditar,
  puedeEditarDatos = puedeEditar,
}: {
  programas: Programa[]
  facultades: Facultad[]
  periodos: Periodo[]
  coordinadores: CoordinadorDisponible[]
  /** Administrador: crea, activa, desactiva y gestiona períodos y coordinadores. */
  puedeEditar: boolean
  /** Administrador o coordinador: edita los datos del programa (el coordinador, sin código ni facultad, D-045). */
  puedeEditarDatos?: boolean
}) {
  const [busqueda, setBusqueda] = useState("")
  const [estado, setEstado] = useState("todos")
  const [facultad, setFacultad] = useState("todas")
  const [editando, setEditando] = useState<Programa | "nuevo" | null>(null)
  const [abiertoId, setAbiertoId] = useState<string | null>(null)
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null)

  const facultadItems = [{ label: "Todas las facultades", value: "todas" }, ...facultades.map((f) => ({ label: f.nombre, value: f.id }))]
  const filas = useMemo(
    () =>
      programas.filter(
        (p) =>
          (estado === "todos" || p.estado === estado) &&
          (facultad === "todas" || p.facultad.id === facultad) &&
          coincide(busqueda, p.nombre, p.codigo),
      ),
    [programas, busqueda, estado, facultad],
  )
  const abierto = programas.find((p) => p.id === abiertoId) ?? null

  function cambiar(p: Programa) {
    const activar = p.estado !== "activo"
    setConfirmacion({
      titulo: `¿${activar ? "Activar" : "Desactivar"} ${p.nombre}?`,
      descripcion: activar
        ? "Podrá volver a tener convocatorias. Su facultad debe estar activa."
        : "No podrá tener convocatorias nuevas. Sus datos, períodos y coordinadores se conservan.",
      accion: activar ? "Activar" : "Desactivar",
      destructiva: !activar,
      motivo: "opcional",
      exito: activar ? "Programa activado" : "Programa desactivado",
      alConfirmar: (motivo) => cambiarEstadoAction("programas", p.id, activar ? "activo" : "inactivo", motivo),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <FiltrosCatalogo busqueda={busqueda} onBusqueda={setBusqueda} estado={estado} onEstado={setEstado} etiqueta="Buscar programas">
        {facultades.length > 0 && (
          <Select items={facultadItems} value={facultad} onValueChange={(v) => setFacultad((v as string) ?? "todas")}>
            <SelectTrigger className="w-full sm:w-64" aria-label="Facultad">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {facultadItems.map((f) => (
                  <SelectItem key={f.value} value={f.value}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
        {puedeEditar && (
          <Button onClick={() => setEditando("nuevo")}>
            <Plus data-icon="inline-start" />
            Nuevo programa
          </Button>
        )}
      </FiltrosCatalogo>
      <Card className="py-0">
        {filas.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <GraduationCap />
              </EmptyMedia>
              <EmptyTitle>{programas.length ? "No hay programas con estos filtros" : "No hay programas para mostrar"}</EmptyTitle>
              <EmptyDescription>
                {puedeEditar ? "Crea el primer programa de maestría." : "Solo ves los programas que tienes asignados como coordinador."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Programa</TableHead>
                <TableHead className="hidden lg:table-cell">Facultad</TableHead>
                <TableHead>Modalidad</TableHead>
                <TableHead className="hidden md:table-cell">Coordinación</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="w-12 pr-4">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((p) => {
                const vigentes = p.asignaciones.filter((a) => a.estado === "activa")
                return (
                  <TableRow key={p.id} className="cursor-pointer" onClick={() => setAbiertoId(p.id)}>
                    <TableCell className="pl-4">
                      <div className="flex min-w-0 flex-col">
                        <span className="font-medium">{p.nombre}</span>
                        <span className="text-xs text-muted-foreground">
                          {p.codigo} · {duracionTexto(p)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">{p.facultad.nombre}</TableCell>
                    <TableCell>{etiquetaModalidad[p.modalidad]}</TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {vigentes.length ? vigentes.map((a) => `${a.coordinador.nombres} ${a.coordinador.apellidos}`).join(", ") : "Sin coordinador"}
                    </TableCell>
                    <TableCell>
                      <EstadoBadge estado={p.estado} />
                    </TableCell>
                    <TableCell className="pr-4" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Acciones para ${p.nombre}`} />}>
                          <MoreHorizontal />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuGroup>
                            <DropdownMenuItem onClick={() => setAbiertoId(p.id)}>
                              <Settings2 />
                              {puedeEditar ? "Períodos y coordinadores" : "Ver detalle"}
                            </DropdownMenuItem>
                          </DropdownMenuGroup>
                          {puedeEditarDatos && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuGroup>
                                <DropdownMenuItem onClick={() => setEditando(p)}>
                                  <Pencil />
                                  Editar datos
                                </DropdownMenuItem>
                                {puedeEditar && (
                                  <DropdownMenuItem variant={p.estado === "activo" ? "destructive" : "default"} onClick={() => cambiar(p)}>
                                    {p.estado === "activo" ? <PowerOff /> : <Power />}
                                    {p.estado === "activo" ? "Desactivar" : "Activar"}
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuGroup>
                            </>
                          )}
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
        Mostrando {filas.length} de {programas.length} programas.
        {puedeEditar
          ? " Los programas no se eliminan; se desactivan."
          : " Puedes editar los datos de tus programas. El código, la facultad, la creación y la activación son del administrador."}
      </p>
      {puedeEditarDatos && (
        <ProgramaDialog programa={editando} facultades={facultades} restringido={!puedeEditar} onClose={() => setEditando(null)} />
      )}
      <ProgramaPanel
        programa={abierto}
        periodos={periodos}
        coordinadores={coordinadores}
        puedeEditar={puedeEditar}
        onClose={() => setAbiertoId(null)}
      />
      <ConfirmarCambio confirmacion={confirmacion} onClose={() => setConfirmacion(null)} />
    </div>
  )
}

const modalidades = (["presencial", "virtual", "hibrida"] as const).map((m) => ({ label: etiquetaModalidad[m], value: m }))
const unidades = [
  { label: "meses", value: "meses" },
  { label: "períodos", value: "periodos" },
]

function ProgramaDialog({
  programa,
  facultades,
  restringido,
  onClose,
}: {
  programa: Programa | "nuevo" | null
  facultades: Facultad[]
  restringido: boolean
  onClose: () => void
}) {
  const actual = programa && programa !== "nuevo" ? programa : null
  const [ocupado, setOcupado] = useState(false)
  return (
    <Dialog open={Boolean(programa)} onOpenChange={(o) => !o && !ocupado && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{actual ? "Editar programa" : "Nuevo programa"}</DialogTitle>
          <DialogDescription>
            {restringido
              ? "El código y la facultad solo los cambia el administrador. Los cambios quedan registrados en la auditoría."
              : "El código institucional es único. Su cambio queda registrado en la auditoría con el valor anterior."}
          </DialogDescription>
        </DialogHeader>
        {programa && (
          <FormularioPrograma
            key={actual?.id ?? "nuevo"}
            actual={actual}
            facultades={facultades}
            restringido={restringido}
            onClose={onClose}
            onOcupado={setOcupado}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function FormularioPrograma({
  actual,
  facultades,
  restringido,
  onClose,
  onOcupado,
}: {
  actual: Programa | null
  facultades: Facultad[]
  restringido: boolean
  onClose: () => void
  onOcupado: (v: boolean) => void
}) {
  const { pendiente, ejecutar } = useAccion()
  // Solo facultades activas, salvo la que ya tiene el programa.
  const opciones = facultades
    .filter((f) => f.estado === "activo" || f.id === actual?.facultad.id)
    .map((f) => ({ label: f.nombre, value: f.id }))
  const [facultadId, setFacultadId] = useState<string | null>(actual?.facultad.id ?? null)
  const [modalidad, setModalidad] = useState<string | null>(actual?.modalidad ?? null)
  const [unidad, setUnidad] = useState<string>(actual?.duracion?.unidad ?? "meses")

  return (
    <form
      className="flex flex-col gap-4"
      action={(datos) => {
        onOcupado(true)
        ejecutar(() => guardarProgramaAction(actual?.id, datos).finally(() => onOcupado(false)), actual ? "Programa actualizado" : "Programa creado", onClose)
      }}
    >
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-[9rem_1fr]">
              <Field>
                <FieldLabel htmlFor="pro-codigo">Código</FieldLabel>
                <Input id="pro-codigo" name="codigo" defaultValue={actual?.codigo} maxLength={30} required readOnly={restringido} />
              </Field>
              <Field>
                <FieldLabel htmlFor="pro-nombre">Nombre oficial</FieldLabel>
                <Input id="pro-nombre" name="nombre" defaultValue={actual?.nombre} maxLength={200} required />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {restringido && actual ? (
                <Field>
                  <FieldLabel htmlFor="pro-facultad">Facultad</FieldLabel>
                  <input type="hidden" name="facultadId" value={actual.facultad.id} />
                  <Input id="pro-facultad" value={actual.facultad.nombre} readOnly />
                </Field>
              ) : (
              <Field>
                <FieldLabel htmlFor="pro-facultad">Facultad</FieldLabel>
                <Select items={opciones} name="facultadId" value={facultadId} onValueChange={(v) => setFacultadId(v as string | null)}>
                  <SelectTrigger id="pro-facultad" className="w-full">
                    <SelectValue placeholder="Elige la facultad" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {opciones.map((f) => (
                        <SelectItem key={f.value} value={f.value}>
                          {f.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              )}
              <Field>
                <FieldLabel htmlFor="pro-modalidad">Modalidad</FieldLabel>
                <Select items={modalidades} name="modalidad" value={modalidad} onValueChange={(v) => setModalidad(v as string | null)}>
                  <SelectTrigger id="pro-modalidad" className="w-full">
                    <SelectValue placeholder="Elige la modalidad" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {modalidades.map((m) => (
                        <SelectItem key={m.value} value={m.value}>
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="pro-duracion">Duración estimada (opcional)</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id="pro-duracion"
                  name="duracionValor"
                  type="number"
                  min={1}
                  max={120}
                  inputMode="numeric"
                  className="w-28"
                  defaultValue={actual?.duracion?.valor}
                />
                <Select items={unidades} name="duracionUnidad" value={unidad} onValueChange={(v) => setUnidad((v as string) ?? "meses")}>
                  <SelectTrigger className="w-36" aria-label="Unidad de la duración">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {unidades.map((u) => (
                        <SelectItem key={u.value} value={u.value}>
                          {u.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <FieldDescription>En meses o en períodos académicos. Déjala vacía si no aplica.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="pro-descripcion">Descripción (opcional)</FieldLabel>
              <Textarea id="pro-descripcion" name="descripcion" defaultValue={actual?.descripcion ?? ""} maxLength={2000} />
            </Field>
            <Field>
              <FieldLabel htmlFor="pro-info">Información académica (opcional)</FieldLabel>
              <Textarea id="pro-info" name="informacionAcademica" defaultValue={actual?.informacionAcademica ?? ""} maxLength={5000} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pendiente} />}>Cancelar</DialogClose>
            <Button type="submit" disabled={pendiente || !facultadId || !modalidad}>
              {pendiente ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
    </form>
  )
}
