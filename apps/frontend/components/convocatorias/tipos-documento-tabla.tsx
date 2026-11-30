"use client"

import { useMemo, useState } from "react"
import { FileText, MoreHorizontal, Pencil, Plus, Power, PowerOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { ConfirmarCambio, EstadoBadge, FiltrosCatalogo, coincide, useAccion, type Confirmacion } from "@/components/institucional/comun"
import { cambiarEstadoTipoDocumentoAction, guardarTipoDocumentoAction } from "@/lib/convocatorias/actions"
import type { TipoDocumento } from "@/lib/convocatorias/tipos"

/** Catálogo de tipos de documento (D-023): de aquí se eligen los requisitos de cada convocatoria. */
export function TiposDocumentoTabla({ tipos }: { tipos: TipoDocumento[] }) {
  const [busqueda, setBusqueda] = useState("")
  const [estado, setEstado] = useState("todos")
  const [editando, setEditando] = useState<TipoDocumento | "nuevo" | null>(null)
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null)

  const filas = useMemo(
    () => tipos.filter((t) => (estado === "todos" || t.estado === estado) && coincide(busqueda, t.nombre, t.codigo)),
    [tipos, busqueda, estado],
  )

  function cambiar(t: TipoDocumento) {
    const activar = t.estado !== "activo"
    setConfirmacion({
      titulo: `¿${activar ? "Activar" : "Desactivar"} «${t.nombre}»?`,
      descripcion: activar
        ? "Se podrá volver a pedir en las convocatorias."
        : "No se podrá pedir en convocatorias nuevas. Las convocatorias que ya lo piden lo conservan.",
      accion: activar ? "Activar" : "Desactivar",
      destructiva: !activar,
      motivo: "opcional",
      exito: activar ? "Tipo de documento activado" : "Tipo de documento desactivado",
      alConfirmar: (motivo) => cambiarEstadoTipoDocumentoAction(t.id, activar ? "activo" : "inactivo", motivo),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <FiltrosCatalogo busqueda={busqueda} onBusqueda={setBusqueda} estado={estado} onEstado={setEstado} etiqueta="Buscar tipos de documento">
        <Button onClick={() => setEditando("nuevo")}>
          <Plus data-icon="inline-start" />
          Nuevo tipo de documento
        </Button>
      </FiltrosCatalogo>
      <Card className="py-0">
        {filas.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileText />
              </EmptyMedia>
              <EmptyTitle>{tipos.length ? "No hay tipos de documento con estos filtros" : "Todavía no hay tipos de documento"}</EmptyTitle>
              <EmptyDescription>Cada convocatoria elige de este catálogo los documentos que pide.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Tipo de documento</TableHead>
                <TableHead>Convocatorias que lo piden</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="w-12 pr-4">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="pl-4">
                    <div className="flex min-w-0 flex-col">
                      <span className="font-medium">{t.nombre}</span>
                      <span className="text-xs text-muted-foreground">
                        {t.codigo}
                        {t.descripcion ? ` · ${t.descripcion}` : ""}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums text-muted-foreground">{t.usos}</TableCell>
                  <TableCell>
                    <EstadoBadge estado={t.estado} />
                  </TableCell>
                  <TableCell className="pr-4">
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Acciones para ${t.nombre}`} />}>
                        <MoreHorizontal />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuGroup>
                          <DropdownMenuItem onClick={() => setEditando(t)}>
                            <Pencil />
                            Editar
                          </DropdownMenuItem>
                          <DropdownMenuItem variant={t.estado === "activo" ? "destructive" : "default"} onClick={() => cambiar(t)}>
                            {t.estado === "activo" ? <PowerOff /> : <Power />}
                            {t.estado === "activo" ? "Desactivar" : "Activar"}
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
        Mostrando {filas.length} de {tipos.length} tipos de documento. No se eliminan; se desactivan.
      </p>
      <TipoDialog tipo={editando} onClose={() => setEditando(null)} />
      <ConfirmarCambio confirmacion={confirmacion} onClose={() => setConfirmacion(null)} />
    </div>
  )
}

function TipoDialog({ tipo, onClose }: { tipo: TipoDocumento | "nuevo" | null; onClose: () => void }) {
  const { pendiente, ejecutar } = useAccion()
  const actual = tipo && tipo !== "nuevo" ? tipo : null
  return (
    <Dialog open={Boolean(tipo)} onOpenChange={(o) => !o && !pendiente && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{actual ? "Editar tipo de documento" : "Nuevo tipo de documento"}</DialogTitle>
          <DialogDescription>El código es único. Los cambios quedan en la auditoría.</DialogDescription>
        </DialogHeader>
        <form
          key={actual?.id ?? "nuevo"}
          className="flex flex-col gap-4"
          action={(datos) =>
            ejecutar(() => guardarTipoDocumentoAction(actual?.id, datos), actual ? "Tipo de documento actualizado" : "Tipo de documento creado", onClose)
          }
        >
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
              <Field>
                <FieldLabel htmlFor="tdo-codigo">Código</FieldLabel>
                <Input id="tdo-codigo" name="codigo" defaultValue={actual?.codigo} maxLength={30} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="tdo-nombre">Nombre</FieldLabel>
                <Input id="tdo-nombre" name="nombre" defaultValue={actual?.nombre} maxLength={150} required />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="tdo-descripcion">Descripción (opcional)</FieldLabel>
              <Textarea id="tdo-descripcion" name="descripcion" defaultValue={actual?.descripcion ?? ""} maxLength={1000} />
              <FieldDescription>Se muestra a los postulantes junto al requisito.</FieldDescription>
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
