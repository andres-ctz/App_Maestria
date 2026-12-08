"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowDown, ArrowUp, CheckCircle2, Info, Plus, TriangleAlert, Trash2 } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { crearPlantillaAction, editarPlantillaAction } from "@/lib/calificaciones/actions"
import {
  AVISO_EDICION,
  MAX_CATEGORIAS,
  MAX_NOMBRE,
  TOTAL_CENTESIMAS,
  formularioDe,
  leerPuntos,
  sumarCentesimas,
  textoCentesimas,
  validarPlantilla,
  type FormularioPlantilla,
  type PlantillaApi,
} from "@/lib/calificaciones/tipos"
import { cn } from "@/lib/utils"
import { useAccion } from "@/components/institucional/comun"

/** Suma en vivo de los puntos (aritmética en centésimas). El estado se dice con texto e icono, no solo con color. */
export function SumaEnVivo({ centesimas }: { centesimas: number }) {
  const resta = TOTAL_CENTESIMAS - centesimas
  const completo = resta === 0
  const Icono = completo ? CheckCircle2 : TriangleAlert
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-3 py-2 text-sm",
        completo ? "bg-success/12 text-success" : resta > 0 ? "bg-warning/15 text-warning-foreground dark:text-warning" : "bg-destructive/12 text-destructive",
      )}
    >
      <Icono className="size-4 shrink-0" aria-hidden />
      <span className="font-medium tabular-nums">{textoCentesimas(centesimas)} de 100 puntos</span>
      <span>{completo ? "La suma es exacta." : resta > 0 ? `Faltan ${textoCentesimas(resta)} puntos.` : `Sobran ${textoCentesimas(-resta)} puntos.`}</span>
    </div>
  )
}

export function PlantillaDialog({ plantilla, onClose }: { plantilla: PlantillaApi | "nueva" | null; onClose: () => void }) {
  const actual = plantilla && plantilla !== "nueva" ? plantilla : null
  const { pendiente, ejecutar } = useAccion()
  const [form, setForm] = useState<FormularioPlantilla>(() => formularioDe(null))
  const [intentado, setIntentado] = useState(false)
  const contador = useRef(1)
  const enfocar = useRef<string | null>(null)

  useEffect(() => {
    if (!plantilla) return
    const f = formularioDe(actual)
    contador.current = f.categorias.length
    setForm(f)
    setIntentado(false)
  }, [plantilla, actual])

  useEffect(() => {
    if (!enfocar.current) return
    document.getElementById(enfocar.current)?.focus()
    enfocar.current = null
  })

  const v = validarPlantilla(form)
  const suma = sumarCentesimas(form.categorias.map((c) => leerPuntos(c.puntos)))
  const activaIncompleta = actual?.estado === "activa" && suma !== TOTAL_CENTESIMAS

  function cambiarCategoria(clave: string, campo: "nombre" | "puntos", valor: string) {
    setForm((f) => ({ ...f, categorias: f.categorias.map((c) => (c.clave === clave ? { ...c, [campo]: valor } : c)) }))
  }
  function anadir() {
    const clave = `c${contador.current++}`
    enfocar.current = `cat-nombre-${clave}`
    setForm((f) => ({ ...f, categorias: [...f.categorias, { clave, nombre: "", puntos: "" }] }))
  }
  function quitar(clave: string) {
    enfocar.current = "plantilla-anadir"
    setForm((f) => ({ ...f, categorias: f.categorias.filter((c) => c.clave !== clave) }))
  }
  function mover(i: number, delta: -1 | 1) {
    const j = i + delta
    if (j < 0 || j >= form.categorias.length) return
    enfocar.current = `cat-${delta === -1 ? "sube" : "baja"}-${form.categorias[i].clave}`
    setForm((f) => {
      const categorias = [...f.categorias]
      ;[categorias[i], categorias[j]] = [categorias[j], categorias[i]]
      return { ...f, categorias }
    })
  }
  function guardar(e: React.FormEvent) {
    e.preventDefault()
    setIntentado(true)
    if (!v.ok || activaIncompleta) return
    ejecutar(() => (actual ? editarPlantillaAction(actual.id, form) : crearPlantillaAction(form)), actual ? "Plantilla actualizada" : "Plantilla creada", onClose)
  }

  return (
    <Dialog open={Boolean(plantilla)} onOpenChange={(o) => !o && !pendiente && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{actual ? "Editar plantilla" : "Nueva plantilla"}</DialogTitle>
          <DialogDescription>
            {actual ? "Cada cambio guardado sube la versión de la plantilla." : "La plantilla nace inactiva (versión 1). Actívala cuando sus categorías sumen 100 puntos."}
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={guardar} noValidate>
          <Alert>
            <Info />
            <AlertDescription>{AVISO_EDICION}</AlertDescription>
          </Alert>
          <Field data-invalid={intentado && v.nombre ? true : undefined}>
            <FieldLabel htmlFor="plantilla-nombre">Nombre de la plantilla</FieldLabel>
            <Input
              id="plantilla-nombre"
              className="h-11"
              value={form.nombre}
              maxLength={MAX_NOMBRE}
              required
              aria-invalid={intentado && v.nombre ? true : undefined}
              aria-describedby={intentado && v.nombre ? "plantilla-nombre-error" : undefined}
              onChange={(e) => setForm((f) => ({ ...f, nombre: e.target.value }))}
            />
            {intentado && v.nombre && <FieldError id="plantilla-nombre-error">{v.nombre}</FieldError>}
          </Field>

          <fieldset className="flex min-w-0 flex-col gap-3">
            <legend className="mb-1 text-sm font-medium">Categorías ({form.categorias.length} de {MAX_CATEGORIAS})</legend>
            <ol className="flex flex-col gap-3">
              {form.categorias.map((c, i) => {
                const e = v.categorias[i]
                const mostrarNombre = intentado && e?.nombre
                const mostrarPuntos = intentado && e?.puntos
                return (
                  <li key={c.clave} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-start">
                    <Field className="sm:flex-1" data-invalid={mostrarNombre ? true : undefined}>
                      <FieldLabel htmlFor={`cat-nombre-${c.clave}`}>Categoría {i + 1}</FieldLabel>
                      <Input
                        id={`cat-nombre-${c.clave}`}
                        className="h-11"
                        value={c.nombre}
                        maxLength={MAX_NOMBRE}
                        aria-invalid={mostrarNombre ? true : undefined}
                        aria-describedby={mostrarNombre ? `cat-nombre-${c.clave}-error` : undefined}
                        onChange={(ev) => cambiarCategoria(c.clave, "nombre", ev.target.value)}
                      />
                      {mostrarNombre && <FieldError id={`cat-nombre-${c.clave}-error`}>{e.nombre}</FieldError>}
                    </Field>
                    <Field className="sm:w-32" data-invalid={mostrarPuntos ? true : undefined}>
                      <FieldLabel htmlFor={`cat-puntos-${c.clave}`}>Puntos</FieldLabel>
                      <Input
                        id={`cat-puntos-${c.clave}`}
                        className="h-11 tabular-nums"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0,00"
                        value={c.puntos}
                        aria-invalid={mostrarPuntos ? true : undefined}
                        aria-describedby={mostrarPuntos ? `cat-puntos-${c.clave}-error` : undefined}
                        onChange={(ev) => cambiarCategoria(c.clave, "puntos", ev.target.value)}
                      />
                      {mostrarPuntos && <FieldError id={`cat-puntos-${c.clave}-error`}>{e.puntos}</FieldError>}
                    </Field>
                    <div className="flex gap-1 sm:pt-6">
                      <Button id={`cat-sube-${c.clave}`} type="button" variant="outline" className="size-11" aria-label={`Subir la categoría ${i + 1}`} disabled={i === 0} onClick={() => mover(i, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button id={`cat-baja-${c.clave}`} type="button" variant="outline" className="size-11" aria-label={`Bajar la categoría ${i + 1}`} disabled={i === form.categorias.length - 1} onClick={() => mover(i, 1)}>
                        <ArrowDown />
                      </Button>
                      <Button type="button" variant="outline" className="size-11" aria-label={`Quitar la categoría ${i + 1}`} disabled={form.categorias.length === 1} onClick={() => quitar(c.clave)}>
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ol>
            {intentado && v.general && <p role="alert" className="text-sm text-destructive">{v.general}</p>}
            <Button id="plantilla-anadir" type="button" variant="outline" className="min-h-11 self-start" disabled={form.categorias.length >= MAX_CATEGORIAS} onClick={anadir}>
              <Plus data-icon="inline-start" />
              Añadir categoría
            </Button>
          </fieldset>

          <SumaEnVivo centesimas={suma} />
          {activaIncompleta && (
            <p role="alert" className="text-sm text-destructive">
              Esta plantilla está activa: solo se puede guardar mientras las categorías sumen exactamente 100 puntos. Desactívala antes si necesitas un borrador.
            </p>
          )}

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" className="min-h-11" disabled={pendiente} />}>Cancelar</DialogClose>
            <Button type="submit" className="min-h-11" disabled={pendiente || activaIncompleta}>
              {pendiente ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
