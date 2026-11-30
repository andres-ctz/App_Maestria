"use client"

import { useMemo, useState } from "react"
import { Building2, MoreHorizontal, Pencil, Plus, Power, PowerOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { cambiarEstadoAction, guardarFacultadAction } from "@/lib/institucional/actions"
import type { Facultad } from "@/lib/institucional/tipos"
import { ConfirmarCambio, EstadoBadge, FiltrosCatalogo, coincide, useAccion, type Confirmacion } from "./comun"

export function FacultadesTabla({ facultades }: { facultades: Facultad[] }) {
  const [busqueda, setBusqueda] = useState("")
  const [estado, setEstado] = useState("todos")
  const [editando, setEditando] = useState<Facultad | "nueva" | null>(null)
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null)

  const filas = useMemo(
    () => facultades.filter((f) => (estado === "todos" || f.estado === estado) && coincide(busqueda, f.nombre, f.codigo)),
    [facultades, busqueda, estado],
  )

  function cambiar(f: Facultad) {
    const activar = f.estado !== "activo"
    setConfirmacion({
      titulo: `¿${activar ? "Activar" : "Desactivar"} ${f.nombre}?`,
      descripcion: activar
        ? "Volverá a estar disponible para programas nuevos."
        : "No se podrán crear ni activar programas en ella. Sus datos y su historial se conservan.",
      accion: activar ? "Activar" : "Desactivar",
      destructiva: !activar,
      motivo: "opcional",
      exito: activar ? "Facultad activada" : "Facultad desactivada",
      alConfirmar: (motivo) => cambiarEstadoAction("facultades", f.id, activar ? "activo" : "inactivo", motivo),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <FiltrosCatalogo busqueda={busqueda} onBusqueda={setBusqueda} estado={estado} onEstado={setEstado} etiqueta="Buscar facultades">
        <Button onClick={() => setEditando("nueva")}>
          <Plus data-icon="inline-start" />
          Nueva facultad
        </Button>
      </FiltrosCatalogo>
      <Card className="py-0">
        {filas.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Building2 />
              </EmptyMedia>
              <EmptyTitle>{facultades.length ? "No hay facultades con estos filtros" : "Todavía no hay facultades"}</EmptyTitle>
              <EmptyDescription>Las facultades agrupan los programas de maestría.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Facultad</TableHead>
                <TableHead>Programas activos</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="w-12 pr-4">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="pl-4">
                    <div className="flex min-w-0 flex-col">
                      <span className="font-medium">{f.nombre}</span>
                      <span className="text-xs text-muted-foreground">
                        {f.codigo}
                        {f.descripcion ? ` · ${f.descripcion}` : ""}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums text-muted-foreground">
                    {f.programasActivos} de {f.programasTotales}
                  </TableCell>
                  <TableCell>
                    <EstadoBadge estado={f.estado} />
                  </TableCell>
                  <TableCell className="pr-4">
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Acciones para ${f.nombre}`} />}>
                        <MoreHorizontal />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuGroup>
                          <DropdownMenuItem onClick={() => setEditando(f)}>
                            <Pencil />
                            Editar
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant={f.estado === "activo" ? "destructive" : "default"}
                            onClick={() => cambiar(f)}
                          >
                            {f.estado === "activo" ? <PowerOff /> : <Power />}
                            {f.estado === "activo" ? "Desactivar" : "Activar"}
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">
        Mostrando {filas.length} de {facultades.length} facultades. Las facultades no se eliminan; se desactivan.
      </p>
      <FacultadDialog facultad={editando} onClose={() => setEditando(null)} />
      <ConfirmarCambio confirmacion={confirmacion} onClose={() => setConfirmacion(null)} />
    </div>
  )
}

function FacultadDialog({ facultad, onClose }: { facultad: Facultad | "nueva" | null; onClose: () => void }) {
  const { pendiente, ejecutar } = useAccion()
  const actual = facultad && facultad !== "nueva" ? facultad : null
  return (
    <Dialog open={Boolean(facultad)} onOpenChange={(o) => !o && !pendiente && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{actual ? "Editar facultad" : "Nueva facultad"}</DialogTitle>
          <DialogDescription>El código es único. Los cambios quedan en la auditoría.</DialogDescription>
        </DialogHeader>
        <form
          key={actual?.id ?? "nueva"}
          className="flex flex-col gap-4"
          action={(datos) => ejecutar(() => guardarFacultadAction(actual?.id, datos), actual ? "Facultad actualizada" : "Facultad creada", onClose)}
        >
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-[9rem_1fr]">
              <Field>
                <FieldLabel htmlFor="fac-codigo">Código</FieldLabel>
                <Input id="fac-codigo" name="codigo" defaultValue={actual?.codigo} maxLength={30} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="fac-nombre">Nombre</FieldLabel>
                <Input id="fac-nombre" name="nombre" defaultValue={actual?.nombre} maxLength={150} required />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="fac-descripcion">Descripción (opcional)</FieldLabel>
              <Textarea id="fac-descripcion" name="descripcion" defaultValue={actual?.descripcion ?? ""} maxLength={1000} />
              <FieldDescription>El código se guarda en mayúsculas, sin espacios.</FieldDescription>
            </Field>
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
