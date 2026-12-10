"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Pencil, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { guardarContactoAction, quitarContactoAction } from "@/lib/perfil/actions"
import {
  contactoVacio,
  formularioContacto,
  MAX_CONTACTOS,
  validarContacto,
  type ContactoEmergencia,
  type DatosContacto,
  type ErroresContacto,
} from "@/lib/perfil/tipos"

const ORDEN: (keyof DatosContacto)[] = ["nombre", "parentesco", "telefono", "correo"]
const idCampo = (c: keyof DatosContacto) => `contacto-${c}`

/** Lista de contactos de emergencia (D-425): hasta tres, con agregar, editar y quitar con confirmación. */
export function ContactosEmergencia({ contactos }: { contactos: ContactoEmergencia[] }) {
  const router = useRouter()
  // `null` = cerrado; `{ contacto: null }` = nuevo.
  const [edicion, setEdicion] = useState<{ contacto: ContactoEmergencia | null } | null>(null)
  const [aQuitar, setAQuitar] = useState<ContactoEmergencia | null>(null)
  const [pendiente, iniciar] = useTransition()
  const lleno = contactos.length >= MAX_CONTACTOS

  function quitar() {
    if (!aQuitar) return
    const c = aQuitar
    iniciar(async () => {
      const r = await quitarContactoAction(c.id)
      if (r.ok) {
        toast.success("Contacto quitado.")
        setAQuitar(null)
        router.refresh()
      } else {
        toast.error("No se pudo quitar el contacto", { description: r.mensaje })
        setAQuitar(null)
      }
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {contactos.length === 0 ? (
        <p className="rounded-tarjeta border border-dashed p-4 text-sm text-muted-foreground">Aún no registras contactos de emergencia.</p>
      ) : (
        <ul className="divide-y rounded-tarjeta esmerilado" aria-label="Contactos de emergencia">
          {contactos.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-col gap-0.5 text-sm">
                <span className="font-medium break-words">
                  {c.nombre}
                  {c.parentesco && <span className="font-normal text-muted-foreground"> · {c.parentesco}</span>}
                </span>
                <span className="tabular-nums text-muted-foreground">{c.telefono}</span>
                {c.correo && <span className="break-all text-muted-foreground">{c.correo}</span>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="min-h-11" onClick={() => setEdicion({ contacto: c })} aria-label={`Editar el contacto ${c.nombre}`}>
                  <Pencil data-icon="inline-start" />
                  Editar
                </Button>
                <Button variant="ghost" className="min-h-11 text-destructive" onClick={() => setAQuitar(c)} aria-label={`Quitar el contacto ${c.nombre}`}>
                  <Trash2 data-icon="inline-start" />
                  Quitar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" className="min-h-11" disabled={lleno} aria-describedby="contactos-limite" onClick={() => setEdicion({ contacto: null })}>
          <Plus data-icon="inline-start" />
          Agregar contacto
        </Button>
        <p id="contactos-limite" className="text-sm text-muted-foreground">
          {lleno ? `Ya tienes ${MAX_CONTACTOS} contactos, el máximo. Quita uno para agregar otro.` : `Puedes registrar hasta ${MAX_CONTACTOS} contactos (${contactos.length} de ${MAX_CONTACTOS}).`}
        </p>
      </div>

      <Dialog open={edicion !== null} onOpenChange={(o) => !o && setEdicion(null)}>
        <DialogContent>
          {edicion && <FormularioContacto key={edicion.contacto?.id ?? "nuevo"} contacto={edicion.contacto} alTerminar={() => { setEdicion(null); router.refresh() }} />}
        </DialogContent>
      </Dialog>

      <AlertDialog open={aQuitar !== null} onOpenChange={(o) => !o && !pendiente && setAQuitar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar el contacto {aQuitar?.nombre}?</AlertDialogTitle>
            <AlertDialogDescription>Dejará de aparecer en tu perfil. Podrás agregarlo de nuevo cuando quieras.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pendiente}>Cancelar</AlertDialogCancel>
            <Button variant="destructive" disabled={pendiente} onClick={quitar}>
              {pendiente ? "Quitando…" : "Quitar contacto"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function FormularioContacto({ contacto, alTerminar }: { contacto: ContactoEmergencia | null; alTerminar: () => void }) {
  const [valores, setValores] = useState<DatosContacto>(() => (contacto ? formularioContacto(contacto) : contactoVacio))
  const [errores, setErrores] = useState<ErroresContacto>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)
  const [pendiente, iniciar] = useTransition()

  function cambiar(campo: keyof DatosContacto, valor: string) {
    setValores((v) => ({ ...v, [campo]: valor }))
    if (errores[campo]) setErrores((e) => ({ ...e, [campo]: undefined }))
  }

  function enviar(ev: React.FormEvent) {
    ev.preventDefault()
    setErrorGeneral(null)
    const nuevos = validarContacto(valores)
    setErrores(nuevos)
    const primero = ORDEN.find((c) => nuevos[c])
    if (primero) {
      document.getElementById(idCampo(primero))?.focus()
      return
    }
    iniciar(async () => {
      const r = await guardarContactoAction(contacto?.id ?? null, valores)
      if (r.ok) {
        toast.success(contacto ? "Contacto actualizado." : "Contacto agregado.")
        alTerminar()
      } else setErrorGeneral(r.mensaje)
    })
  }

  const campo = (c: keyof DatosContacto, etiqueta: string, props: React.ComponentProps<typeof Input>, obligatorio = false) => {
    const id = idCampo(c)
    return (
      <Field data-invalid={errores[c] ? true : undefined}>
        <FieldLabel htmlFor={id}>
          {etiqueta}
          {obligatorio && <span aria-hidden> *</span>}
        </FieldLabel>
        <Input id={id} name={c} value={valores[c]} required={obligatorio} className="min-h-11" aria-invalid={errores[c] ? true : undefined} aria-describedby={errores[c] ? `${id}-error` : undefined} onChange={(e) => cambiar(c, e.target.value)} {...props} />
        {errores[c] && (
          <p id={`${id}-error`} className="text-sm text-destructive">
            {errores[c]}
          </p>
        )}
      </Field>
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4" aria-label={contacto ? "Editar contacto de emergencia" : "Nuevo contacto de emergencia"}>
      <DialogHeader>
        <DialogTitle>{contacto ? "Editar contacto" : "Agregar contacto"}</DialogTitle>
        <DialogDescription>Los campos marcados con * son obligatorios.</DialogDescription>
      </DialogHeader>
      <div aria-live="assertive" role="alert">
        {errorGeneral && <p className="rounded-xl border border-destructive/50 p-2 text-sm text-destructive">{errorGeneral}</p>}
      </div>
      <FieldGroup>
        {campo("nombre", "Nombre completo", { autoComplete: "off" }, true)}
        {campo("parentesco", "Parentesco", { autoComplete: "off", placeholder: "Por ejemplo, madre" })}
        {campo("telefono", "Teléfono", { type: "tel", autoComplete: "off", placeholder: "+593 99 123 4567" }, true)}
        {campo("correo", "Correo electrónico", { type: "email", autoComplete: "off", placeholder: "nombre@ejemplo.example" })}
      </FieldGroup>
      <Button type="submit" className="min-h-11" disabled={pendiente}>
        {pendiente ? "Guardando…" : "Guardar contacto"}
      </Button>
    </form>
  )
}
