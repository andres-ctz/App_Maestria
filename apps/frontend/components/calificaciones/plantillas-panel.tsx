"use client"

import { useState } from "react"
import { ListChecks, Pencil, Plus, Power, PowerOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToneBadge } from "@/components/status/status-badge"
import { ConfirmarCambio, type Confirmacion } from "@/components/institucional/comun"
import { activarPlantillaAction, desactivarPlantillaAction } from "@/lib/calificaciones/actions"
import { sumaDePlantilla, sumaEs100, textoCentesimas, textoPuntosApi, type PlantillaApi } from "@/lib/calificaciones/tipos"
import { PlantillaDialog } from "./plantilla-dialog"

export function PlantillasPanel({ plantillas }: { plantillas: PlantillaApi[] }) {
  const [editando, setEditando] = useState<PlantillaApi | "nueva" | null>(null)
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null)

  function cambiar(p: PlantillaApi) {
    const activar = p.estado !== "activa"
    setConfirmacion({
      titulo: `¿${activar ? "Activar" : "Desactivar"} «${p.nombre}»?`,
      descripcion: activar
        ? "Solo se puede activar si sus categorías suman exactamente 100 puntos. Quedará disponible para los planes de calificación nuevos."
        : "Dejará de ofrecerse para planes nuevos. Los planes que ya la usan conservan su propia copia de las categorías (D-263).",
      accion: activar ? "Activar" : "Desactivar",
      destructiva: !activar,
      motivo: "no",
      exito: activar ? "Plantilla activada" : "Plantilla desactivada",
      alConfirmar: () => (activar ? activarPlantillaAction(p.id) : desactivarPlantillaAction(p.id)),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground text-pretty">
          Una plantilla reparte 100 puntos entre categorías. Solo las plantillas activas se ofrecen a los tutores. Editar una plantilla no cambia los planes que ya la usan (D-263).
        </p>
        <Button className="min-h-11" onClick={() => setEditando("nueva")}>
          <Plus data-icon="inline-start" />
          Nueva plantilla
        </Button>
      </div>
      <Card className="py-0">
        {plantillas.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ListChecks />
              </EmptyMedia>
              <EmptyTitle>Todavía no hay plantillas</EmptyTitle>
              <EmptyDescription>Crea la primera: nace inactiva y se activa cuando sus categorías suman 100 puntos.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <caption className="sr-only">Plantillas institucionales de calificación</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="pl-4">Plantilla</TableHead>
                <TableHead scope="col">Estado</TableHead>
                <TableHead scope="col">Versión</TableHead>
                <TableHead scope="col">Total</TableHead>
                <TableHead scope="col" className="min-w-56">Categorías</TableHead>
                <TableHead scope="col" className="pr-4">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plantillas.map((p) => {
                const total = sumaDePlantilla(p)
                return (
                  <TableRow key={p.id}>
                    <TableHead scope="row" className="pl-4 font-medium whitespace-normal">{p.nombre}</TableHead>
                    <TableCell>
                      <ToneBadge tone={p.estado === "activa" ? "success" : "neutral"}>{p.estado === "activa" ? "Activa" : "Inactiva"}</ToneBadge>
                    </TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">{p.version}</TableCell>
                    <TableCell className="tabular-nums">
                      {textoCentesimas(total)} de 100
                      {!sumaEs100(total) && <span className="block text-xs text-warning-foreground dark:text-warning">No suma 100</span>}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <ul className="flex flex-col gap-0.5 text-sm">
                        {p.categorias.map((c) => (
                          <li key={c.id} className="flex justify-between gap-3">
                            <span>{c.nombre}</span>
                            <span className="tabular-nums text-muted-foreground">{textoPuntosApi(c.puntos)}</span>
                          </li>
                        ))}
                      </ul>
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button variant="outline" className="min-h-11" onClick={() => setEditando(p)} aria-label={`Editar ${p.nombre}`}>
                          <Pencil data-icon="inline-start" />
                          Editar
                        </Button>
                        <Button variant="outline" className="min-h-11" onClick={() => cambiar(p)} aria-label={`${p.estado === "activa" ? "Desactivar" : "Activar"} ${p.nombre}`}>
                          {p.estado === "activa" ? <PowerOff data-icon="inline-start" /> : <Power data-icon="inline-start" />}
                          {p.estado === "activa" ? "Desactivar" : "Activar"}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
        {plantillas.length} {plantillas.length === 1 ? "plantilla" : "plantillas"}; {plantillas.filter((p) => p.estado === "activa").length} activas.
      </p>
      <PlantillaDialog plantilla={editando} onClose={() => setEditando(null)} />
      <ConfirmarCambio confirmacion={confirmacion} onClose={() => setConfirmacion(null)} />
    </div>
  )
}
