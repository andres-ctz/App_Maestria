"use client"

import { useMemo, useState } from "react"
import { CalendarRange, MoreHorizontal, Pencil, Plus, Power, PowerOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDate } from "@/lib/format"
import { cambiarEstadoAction, guardarPeriodoAction } from "@/lib/institucional/actions"
import type { Periodo } from "@/lib/institucional/tipos"
import { ConfirmarCambio, EstadoBadge, FiltrosCatalogo, coincide, useAccion, type Confirmacion } from "./comun"

export function PeriodosTabla({ periodos, puedeEditar }: { periodos: Periodo[]; puedeEditar: boolean }) {
  const [busqueda, setBusqueda] = useState("")
  const [estado, setEstado] = useState("todos")
  const [editando, setEditando] = useState<Periodo | "nuevo" | null>(null)
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null)

  const filas = useMemo(
    () => periodos.filter((p) => (estado === "todos" || p.estado === estado) && coincide(busqueda, p.nombre, p.codigo)),
    [periodos, busqueda, estado],
  )

  function cambiar(p: Periodo) {
    const activar = p.estado !== "activo"
    setConfirmacion({
      titulo: `¿${activar ? "Activar" : "Desactivar"} el período ${p.codigo}?`,
      descripcion: activar
        ? "Se podrá volver a asociar a programas."
        : "No se podrá asociar a programas nuevos y los coordinadores dejarán de verlo. Su historial se conserva.",
      accion: activar ? "Activar" : "Desactivar",
      destructiva: !activar,
      motivo: activar ? "opcional" : "obligatorio",
      exito: activar ? "Período activado" : "Período desactivado",
      alConfirmar: (motivo) => cambiarEstadoAction("periodos", p.id, activar ? "activo" : "inactivo", motivo),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <FiltrosCatalogo busqueda={busqueda} onBusqueda={setBusqueda} estado={estado} onEstado={setEstado} etiqueta="Buscar períodos">
        {puedeEditar && (
          <Button onClick={() => setEditando("nuevo")}>
            <Plus data-icon="inline-start" />
            Nuevo período
          </Button>
        )}
      </FiltrosCatalogo>
      <Card className="py-0">
        {filas.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CalendarRange />
              </EmptyMedia>
              <EmptyTitle>{periodos.length ? "No hay períodos con estos filtros" : "No hay períodos para mostrar"}</EmptyTitle>
              <EmptyDescription>
                {puedeEditar ? "Crea el primer período académico." : "Solo ves los períodos activos de los programas que coordinas."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Período</TableHead>
                <TableHead>Fechas</TableHead>
                <TableHead className="hidden md:table-cell">Programas</TableHead>
                <TableHead>Estado</TableHead>
                {puedeEditar && (
                  <TableHead className="w-12 pr-4">
                    <span className="sr-only">Acciones</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="pl-4">
                    <div className="flex flex-col">
                      <span className="font-medium">{p.nombre}</span>
                      <span className="text-xs text-muted-foreground">{p.codigo}</span>
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums text-muted-foreground">
                    {formatDate(p.fechaInicio)} – {formatDate(p.fechaFin)}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {p.programas.length ? p.programas.map((x) => x.codigo).join(", ") : "Sin programas"}
                  </TableCell>
                  <TableCell>
                    <EstadoBadge estado={p.estado} />
                  </TableCell>
                  {puedeEditar && (
                    <TableCell className="pr-4">
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Acciones para ${p.nombre}`} />}>
                          <MoreHorizontal />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuGroup>
                            <DropdownMenuItem onClick={() => setEditando(p)}>
                              <Pencil />
                              Editar
                            </DropdownMenuItem>
                            <DropdownMenuItem variant={p.estado === "activo" ? "destructive" : "default"} onClick={() => cambiar(p)}>
                              {p.estado === "activo" ? <PowerOff /> : <Power />}
                              {p.estado === "activo" ? "Desactivar" : "Activar"}
                            </DropdownMenuItem>
                          </DropdownMenuGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">
        Mostrando {filas.length} de {periodos.length} períodos. Los períodos no se eliminan; se desactivan con motivo.
      </p>
      {puedeEditar && <PeriodoDialog periodo={editando} onClose={() => setEditando(null)} />}
      <ConfirmarCambio confirmacion={confirmacion} onClose={() => setConfirmacion(null)} />
    </div>
  )
}

function PeriodoDialog({ periodo, onClose }: { periodo: Periodo | "nuevo" | null; onClose: () => void }) {
  const { pendiente, ejecutar } = useAccion()
  const actual = periodo && periodo !== "nuevo" ? periodo : null
  return (
    <Dialog open={Boolean(periodo)} onOpenChange={(o) => !o && !pendiente && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{actual ? "Editar período" : "Nuevo período académico"}</DialogTitle>
          <DialogDescription>Las fechas deben ser coherentes: el fin, después del inicio.</DialogDescription>
        </DialogHeader>
        <form
          key={actual?.id ?? "nuevo"}
          className="flex flex-col gap-4"
          action={(datos) => ejecutar(() => guardarPeriodoAction(actual?.id, datos), actual ? "Período actualizado" : "Período creado", onClose)}
        >
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-[9rem_1fr]">
              <Field>
                <FieldLabel htmlFor="per-codigo">Código</FieldLabel>
                <Input id="per-codigo" name="codigo" defaultValue={actual?.codigo} placeholder="2027-I" maxLength={30} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="per-nombre">Nombre</FieldLabel>
                <Input id="per-nombre" name="nombre" defaultValue={actual?.nombre} placeholder="Período 2027-I" maxLength={150} required />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="per-inicio">Fecha de inicio</FieldLabel>
                <Input id="per-inicio" name="fechaInicio" type="date" defaultValue={actual?.fechaInicio} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="per-fin">Fecha de fin</FieldLabel>
                <Input id="per-fin" name="fechaFin" type="date" defaultValue={actual?.fechaFin} required />
              </Field>
            </div>
            {actual && (
              <FieldDescription>
                Cuando existan convocatorias y cursos, cambiar las fechas se validará contra ellos (§4.3).
              </FieldDescription>
            )}
          </FieldGroup>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pendiente} />}>Cancelar</DialogClose>
            <Button type="submit" disabled={pendiente}>
              {pendiente ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
