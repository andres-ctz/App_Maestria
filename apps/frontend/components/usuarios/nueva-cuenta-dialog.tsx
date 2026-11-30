"use client"

import { useActionState, useEffect, useState } from "react"
import { toast } from "sonner"
import { AlertCircle } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { etiquetaRol } from "@/lib/access"
import type { Role } from "@/lib/types"
import { crearUsuarioAction, type EstadoCuentaNueva } from "@/lib/usuarios/actions"

const ROLES: Role[] = ["admin", "coordinador", "tutor", "postulante"]
const tiposIdentificacion = [
  { label: "Cédula", value: "cedula" },
  { label: "Pasaporte", value: "pasaporte" },
]

/** Alta de una cuenta institucional. La persona recibe un correo para crear su contraseña (§2.6, §2.8). */
export function NuevaCuentaDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (abierto: boolean) => void }) {
  // Cada apertura monta un formulario nuevo, sin restos del anterior.
  const [intento, setIntento] = useState(0)
  useEffect(() => {
    if (open) setIntento((n) => n + 1)
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Nueva cuenta institucional</DialogTitle>
          <DialogDescription>
            La persona recibirá un correo para crear su propia contraseña. Nadie más la conoce, ni siquiera el
            administrador.
          </DialogDescription>
        </DialogHeader>
        <FormularioCuenta key={intento} onCreada={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function FormularioCuenta({ onCreada }: { onCreada: () => void }) {
  const [estado, accion, pendiente] = useActionState<EstadoCuentaNueva, FormData>(crearUsuarioAction, {})
  const [tipo, setTipo] = useState(estado.valores?.tipoIdentificacion ?? "cedula")
  const [roles, setRoles] = useState<Role[]>(estado.roles ?? [])
  const v = estado.valores ?? {}

  useEffect(() => {
    if (estado.ok) {
      toast.success("Cuenta creada", { description: `Enviamos el correo de activación a ${estado.correo}.` })
      onCreada()
    }
  }, [estado, onCreada])

  return (
    <form action={accion} className="flex flex-col gap-4">
      {estado.error && (
        <Alert variant="destructive" aria-live="assertive">
          <AlertCircle />
          <AlertTitle>No se creó la cuenta</AlertTitle>
          <AlertDescription>{estado.error}</AlertDescription>
        </Alert>
      )}
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="nc-nombres">Nombres</FieldLabel>
            <Input id="nc-nombres" name="nombres" defaultValue={v.nombres} maxLength={100} required />
          </Field>
          <Field>
            <FieldLabel htmlFor="nc-apellidos">Apellidos</FieldLabel>
            <Input id="nc-apellidos" name="apellidos" defaultValue={v.apellidos} maxLength={100} required />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <Field>
            <FieldLabel htmlFor="nc-tipo">Identificación</FieldLabel>
            <Select items={tiposIdentificacion} name="tipoIdentificacion" value={tipo} onValueChange={(t) => setTipo((t as string) ?? "cedula")}>
              <SelectTrigger id="nc-tipo" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {tiposIdentificacion.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="nc-numero">Número</FieldLabel>
            <Input
              id="nc-numero"
              name="numeroIdentificacion"
              inputMode={tipo === "cedula" ? "numeric" : "text"}
              defaultValue={v.numeroIdentificacion}
              maxLength={20}
              required
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="nc-correo">Correo electrónico</FieldLabel>
            <Input id="nc-correo" name="correo" type="email" defaultValue={v.correo} maxLength={254} required />
            <FieldDescription>Será su usuario para iniciar sesión.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="nc-telefono">Teléfono</FieldLabel>
            <Input id="nc-telefono" name="telefono" type="tel" placeholder="+593 99 123 4567" defaultValue={v.telefono} maxLength={20} required />
          </Field>
        </div>
        <FieldSet>
          <FieldLegend variant="label">Roles</FieldLegend>
          <div className="grid gap-3 sm:grid-cols-2">
            {ROLES.map((r) => (
              <Field key={r} orientation="horizontal">
                <Checkbox
                  id={`nc-rol-${r}`}
                  checked={roles.includes(r)}
                  onCheckedChange={(marcado) =>
                    setRoles((prev) => (marcado ? [...new Set([...prev, r])] : prev.filter((x) => x !== r)))
                  }
                />
                <FieldLabel htmlFor={`nc-rol-${r}`} className="font-normal">
                  {etiquetaRol[r]}
                </FieldLabel>
              </Field>
            ))}
          </div>
          {roles.map((r) => (
            <input key={r} type="hidden" name="roles" value={r} />
          ))}
          <FieldDescription>Las asignaciones a programas y cursos se gestionan aparte.</FieldDescription>
        </FieldSet>
      </FieldGroup>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" disabled={pendiente} />}>Cancelar</DialogClose>
        <Button type="submit" disabled={pendiente || roles.length === 0}>
          {pendiente ? "Creando…" : "Crear y enviar activación"}
        </Button>
      </DialogFooter>
    </form>
  )
}
