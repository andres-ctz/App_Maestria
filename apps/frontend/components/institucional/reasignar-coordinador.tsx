"use client"

import { useState } from "react"
import { UserRoundCog } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { reasignarCoordinadorAction } from "@/lib/institucional/actions"
import type { Asignacion } from "@/lib/institucional/tipos"
import { useAccion } from "./comun"

/**
 * «Reasignar» (D-429, solo administración, solo asignaciones vigentes): finaliza la asignación y crea la del nuevo
 * coordinador en una sola operación. Los candidatos son los mismos que se ofrecen al asignar.
 */
export function ReasignarCoordinador({ asignacion: a, candidatos }: { asignacion: Asignacion; candidatos: { label: string; value: string }[] }) {
  const [abierto, setAbierto] = useState(false)
  const [nuevo, setNuevo] = useState<string | null>(null)
  const [motivo, setMotivo] = useState("")
  const { pendiente, ejecutar } = useAccion()
  const nombre = `${a.coordinador.nombres} ${a.coordinador.apellidos}`
  const idMotivo = `motivo-reasignar-${a.id}`

  function cerrar() {
    setAbierto(false)
    setNuevo(null)
    setMotivo("")
  }

  return (
    <>
      <Button size="sm" variant="outline" aria-label={`Reasignar la coordinación de ${nombre}`} onClick={() => setAbierto(true)}>
        <UserRoundCog data-icon="inline-start" />
        Reasignar
      </Button>
      <Dialog open={abierto} onOpenChange={(o) => !o && !pendiente && cerrar()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reasignar la coordinación de {nombre}</DialogTitle>
            <DialogDescription>Su asignación se finaliza y queda en el historial; el nuevo coordinador queda asignado al programa de inmediato.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`nuevo-coordinador-${a.id}`}>Nuevo coordinador</FieldLabel>
            <Select items={candidatos} value={nuevo} onValueChange={(v) => setNuevo(v as string | null)}>
              <SelectTrigger id={`nuevo-coordinador-${a.id}`} className="min-w-0 w-full" aria-label="Nuevo coordinador">
                <SelectValue placeholder={candidatos.length ? "Elige un coordinador" : "No hay coordinadores disponibles"} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {candidatos.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor={idMotivo}>Motivo <span aria-hidden="true">*</span></FieldLabel>
            <Textarea id={idMotivo} required value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} aria-describedby={`${idMotivo}-ayuda`} />
            <FieldDescription id={`${idMotivo}-ayuda`}>Queda registrado en la auditoría.</FieldDescription>
          </Field>
          <DialogFooter>
            <Button variant="outline" disabled={pendiente} onClick={cerrar}>
              Cancelar
            </Button>
            <Button disabled={!nuevo || motivo.trim().length < 3 || pendiente} onClick={() => nuevo && ejecutar(() => reasignarCoordinadorAction(a.id, nuevo, motivo), "Coordinación reasignada", cerrar)}>
              {pendiente ? "Reasignando…" : "Reasignar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
