"use client"

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Search } from "lucide-react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ToneBadge } from "@/components/status/status-badge"
import type { ResultadoAccion } from "@/lib/institucional/actions"
import type { EstadoCatalogo } from "@/lib/institucional/tipos"

export function EstadoBadge({ estado }: { estado: EstadoCatalogo }) {
  return <ToneBadge tone={estado === "activo" ? "success" : "neutral"}>{estado === "activo" ? "Activo" : "Inactivo"}</ToneBadge>
}

/** Ejecuta una Server Action, avisa con un toast y refresca los datos de la página. */
export function useAccion() {
  const router = useRouter()
  const [pendiente, startTransition] = useTransition()
  function ejecutar(accion: () => Promise<ResultadoAccion>, exito: string, alTerminar?: () => void) {
    startTransition(async () => {
      const r = await accion()
      if (r.ok) {
        toast.success(exito)
        alTerminar?.()
        router.refresh()
      } else {
        toast.error("No se completó la operación", { description: r.mensaje })
      }
    })
  }
  return { pendiente, ejecutar }
}

export interface Confirmacion {
  titulo: string
  descripcion: string
  accion: string
  destructiva?: boolean
  /** Sin motivo, con motivo opcional o con motivo obligatorio (desactivar períodos, cambiar asignaciones). */
  motivo: "no" | "opcional" | "obligatorio"
  alConfirmar: (motivo: string) => Promise<ResultadoAccion>
  exito: string
  /** Aviso no bloqueante que se muestra dentro del diálogo. */
  aviso?: React.ReactNode
}

/** Confirmación de un cambio de estado, con motivo que queda en la auditoría. */
export function ConfirmarCambio({ confirmacion, onClose, finalFocus }: { confirmacion: Confirmacion | null; onClose: () => void; finalFocus?: () => HTMLElement | null | undefined }) {
  const [motivo, setMotivo] = useState("")
  const { pendiente, ejecutar } = useAccion()

  useEffect(() => {
    if (confirmacion) setMotivo("")
  }, [confirmacion])

  const falta = confirmacion?.motivo === "obligatorio" && motivo.trim().length < 3

  return (
    <AlertDialog open={Boolean(confirmacion)} onOpenChange={(o) => !o && !pendiente && onClose()}>
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmacion?.titulo}</AlertDialogTitle>
          <AlertDialogDescription>{confirmacion?.descripcion}</AlertDialogDescription>
        </AlertDialogHeader>
        {confirmacion?.aviso}
        {confirmacion && confirmacion.motivo !== "no" && (
          <Field>
            <FieldLabel htmlFor="motivo-cambio">Motivo{confirmacion.motivo === "opcional" ? " (opcional)" : ""}</FieldLabel>
            <Textarea id="motivo-cambio" value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} />
            <FieldDescription>Queda registrado en la auditoría.</FieldDescription>
          </Field>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pendiente}>Cancelar</AlertDialogCancel>
          <Button
            variant={confirmacion?.destructiva ? "destructive" : "default"}
            disabled={pendiente || falta}
            onClick={() => confirmacion && ejecutar(() => confirmacion.alConfirmar(motivo), confirmacion.exito, onClose)}
          >
            {pendiente ? "Guardando…" : confirmacion?.accion}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Búsqueda y filtro de estado, sobre la lista ya cargada (son catálogos pequeños). */
export function FiltrosCatalogo({
  busqueda,
  onBusqueda,
  estado,
  onEstado,
  etiqueta,
  children,
}: {
  busqueda: string
  onBusqueda: (v: string) => void
  estado: string
  onEstado: (v: string) => void
  etiqueta: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
      <InputGroup className="xl:max-w-xs">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput value={busqueda} onChange={(e) => onBusqueda(e.target.value)} placeholder="Buscar por nombre o código" aria-label={etiqueta} />
      </InputGroup>
      <ToggleGroup variant="outline" value={[estado]} onValueChange={(v) => onEstado((v[0] as string) ?? "todos")} aria-label="Filtrar por estado">
        <ToggleGroupItem value="todos">Todos</ToggleGroupItem>
        <ToggleGroupItem value="activo">Activos</ToggleGroupItem>
        <ToggleGroupItem value="inactivo">Inactivos</ToggleGroupItem>
      </ToggleGroup>
      {children && <div className="flex flex-wrap gap-2 xl:ml-auto">{children}</div>}
    </div>
  )
}

export function coincide(texto: string, ...campos: (string | null | undefined)[]): boolean {
  const t = texto.trim().toLowerCase()
  return !t || campos.some((c) => c?.toLowerCase().includes(t))
}
