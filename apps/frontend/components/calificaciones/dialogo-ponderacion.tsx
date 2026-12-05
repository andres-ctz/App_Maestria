"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { editarPonderacionAction, ponderarElementoAction } from "@/lib/calificaciones/actions"
import {
  MAX_MOTIVO,
  disponiblesParaEditar,
  motivoObligatorio,
  textoPuntosApi,
  validarMotivo,
  validarPuntos,
  type CategoriaPlanApi,
  type PonderacionApi,
  type SinPonderarApi,
} from "@/lib/calificaciones/tipos"

export type EstadoDialogoPonderacion = { tipo: "ponderar"; elemento: SinPonderarApi } | { tipo: "editar"; ponderacion: PonderacionApi }

/** Ponderar un elemento o editar sus puntos. Con calificaciones publicadas, editar exige motivo (D-272). */
export function DialogoPonderacion({ asignaturaId, categorias, estado, onClose }: { asignaturaId: string; categorias: CategoriaPlanApi[]; estado: EstadoDialogoPonderacion; onClose: () => void }) {
  const router = useRouter()
  const editar = estado.tipo === "editar"
  const elemento = editar ? estado.ponderacion.elemento : estado.elemento
  const propia = editar ? estado.ponderacion : null
  const propuesta = !editar ? estado.elemento.propuesta : null // D-266: precarga de la sustituta
  const [categoriaId, setCategoriaId] = useState(propia?.categoriaPlanId ?? propuesta?.categoriaPlanId ?? (categorias.find((c) => Number(c.disponibles) > 0) ?? categorias[0])?.id ?? "")
  const [puntos, setPuntos] = useState(propia ? textoPuntosApi(propia.puntos) : propuesta ? textoPuntosApi(propuesta.puntos) : "")
  const [motivo, setMotivo] = useState("")
  const [intentado, setIntentado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendiente, startTransition] = useTransition()

  const exigeMotivo = propia ? motivoObligatorio(propia) : false
  const vPuntos = validarPuntos(puntos)
  const errMotivo = editar ? validarMotivo(motivo, exigeMotivo) : null
  const categoria = categorias.find((c) => c.id === categoriaId)
  const disponibles = categoria ? (propia ? disponiblesParaEditar(categoria, propia) : categoria.disponibles) : "0.00"
  const items = categorias.map((c) => ({ value: c.id, label: c.nombre }))
  const sinCambios = editar && propia && vPuntos.ok && textoPuntosApi(propia.puntos) === textoPuntosApi(((vPuntos.centesimas ?? 0) / 100).toFixed(2)) && categoriaId === propia.categoriaPlanId

  function guardar(e: React.FormEvent) {
    e.preventDefault()
    setIntentado(true)
    setError(null)
    if (!vPuntos.ok || errMotivo || !categoriaId) return
    if (sinCambios) return setError("No hay cambios que guardar.")
    startTransition(async () => {
      const r = propia
        ? await editarPonderacionAction(asignaturaId, propia.id, { puntos, categoriaPlanId: categoriaId !== propia.categoriaPlanId ? categoriaId : undefined, motivo }, exigeMotivo)
        : await ponderarElementoAction(asignaturaId, { tipo: elemento.tipo, id: elemento.id }, categoriaId, puntos)
      if (r.ok) {
        toast.success(propia ? "Ponderación actualizada" : "Elemento ponderado")
        onClose()
        router.refresh()
      } else setError(r.mensaje)
    })
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editar ? "Editar la ponderación" : "Ponderar el elemento"}</DialogTitle>
          <DialogDescription className="break-words">«{elemento.titulo}»</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={guardar} noValidate>
          <Field>
            <FieldLabel id="pond-categoria-etiqueta">Categoría</FieldLabel>
            <Select items={items} value={categoriaId} onValueChange={(v) => setCategoriaId((v as string) ?? "")}>
              <SelectTrigger className="min-h-11 w-full" aria-labelledby="pond-categoria-etiqueta">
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
            <FieldDescription aria-live="polite">Puntos disponibles en la categoría: {textoPuntosApi(disponibles)}.</FieldDescription>
          </Field>
          <Field data-invalid={intentado && !vPuntos.ok ? true : undefined}>
            <FieldLabel htmlFor="pond-puntos">Puntos</FieldLabel>
            <Input
              id="pond-puntos"
              className="h-11"
              inputMode="decimal"
              autoComplete="off"
              value={puntos}
              aria-invalid={intentado && !vPuntos.ok ? true : undefined}
              aria-describedby={intentado && !vPuntos.ok ? "pond-puntos-error" : "pond-puntos-ayuda"}
              onChange={(e) => setPuntos(e.target.value)}
            />
            {intentado && !vPuntos.ok ? <FieldError id="pond-puntos-error">{vPuntos.error}</FieldError> : <FieldDescription id="pond-puntos-ayuda">De 0,01 a 100, con coma o punto y hasta 2 decimales.</FieldDescription>}
          </Field>
          {editar && (
            <Field data-invalid={intentado && errMotivo ? true : undefined}>
              <FieldLabel htmlFor="pond-motivo">Motivo{exigeMotivo ? "" : " (opcional)"}</FieldLabel>
              <Textarea id="pond-motivo" value={motivo} maxLength={MAX_MOTIVO} aria-invalid={intentado && errMotivo ? true : undefined} aria-describedby="pond-motivo-ayuda" onChange={(e) => setMotivo(e.target.value)} />
              {intentado && errMotivo ? (
                <FieldError id="pond-motivo-ayuda">{errMotivo}</FieldError>
              ) : (
                <FieldDescription id="pond-motivo-ayuda">{exigeMotivo ? "Obligatorio: el elemento tiene calificaciones publicadas (D-272). " : ""}Queda registrado en la auditoría.</FieldDescription>
              )}
            </Field>
          )}
          <div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" className="min-h-11" disabled={pendiente} />}>Cancelar</DialogClose>
            <Button type="submit" className="min-h-11" disabled={pendiente}>
              {pendiente ? "Guardando…" : editar ? "Guardar cambios" : "Ponderar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
