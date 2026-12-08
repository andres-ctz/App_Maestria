"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { asignarPlantillaAdminAction, asignarPlantillaTutorAction } from "@/lib/calificaciones/actions"
import { textoPuntosApi, type PlantillaDisponibleApi } from "@/lib/calificaciones/tipos"

/** Elegir la plantilla de la asignatura: vista previa de sus categorías y confirmación (D-264). */
export function DialogoPlantillaPlan({ modo, asignaturaId, plantillas, actualId, onClose }: { modo: "tutor" | "admin"; asignaturaId: string; plantillas: PlantillaDisponibleApi[]; actualId: string | null; onClose: () => void }) {
  const router = useRouter()
  const [elegida, setElegida] = useState(actualId && plantillas.some((p) => p.id === actualId) ? actualId : (plantillas[0]?.id ?? ""))
  const [error, setError] = useState<string | null>(null)
  const [pendiente, startTransition] = useTransition()
  const plantilla = plantillas.find((p) => p.id === elegida) ?? null
  const items = plantillas.map((p) => ({ value: p.id, label: `${p.nombre} (v${p.version})` }))

  function confirmar() {
    if (!plantilla) return
    setError(null)
    startTransition(async () => {
      const r = await (modo === "admin" ? asignarPlantillaAdminAction : asignarPlantillaTutorAction)(asignaturaId, plantilla.id)
      if (r.ok) {
        toast.success("Plantilla asignada")
        onClose()
        router.refresh()
      } else setError(r.mensaje)
    })
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{actualId ? "Cambiar la plantilla" : "Asignar plantilla"}</DialogTitle>
          <DialogDescription>El plan guarda su propia copia de las categorías. Mientras no haya ponderaciones puedes cambiarla; después ya no.</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel id="plan-plantilla-etiqueta">Plantilla</FieldLabel>
          <Select items={items} value={elegida} onValueChange={(v) => setElegida((v as string) ?? "")}>
            <SelectTrigger className="min-h-11 w-full" aria-labelledby="plan-plantilla-etiqueta">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {items.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        {plantilla && (
          <section aria-label="Vista previa de las categorías" className="flex flex-col gap-2">
            <p className="text-sm font-medium">Categorías ({textoPuntosApi(plantilla.totalPuntos)} puntos)</p>
            <ul className="flex flex-col divide-y rounded-lg border">
              {plantilla.categorias.map((c, i) => (
                <li key={`${c.nombre}-${i}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 break-words">{c.nombre}</span>
                  <span className="shrink-0 font-medium tabular-nums">{textoPuntosApi(c.puntos)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div aria-live="polite">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" className="min-h-11" disabled={pendiente} />}>Cancelar</DialogClose>
          <Button type="button" className="min-h-11" disabled={pendiente || !plantilla || plantilla.id === actualId} onClick={confirmar}>
            {pendiente ? "Guardando…" : "Confirmar plantilla"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
