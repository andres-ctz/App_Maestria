"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { guardarPerfilAction } from "@/lib/perfil/actions"
import { fechaVista, formularioPerfil, hoyIso, MAX_DIRECCION, validarPerfil, type DatosPerfil, type ErroresPerfil, type UsuarioPerfil } from "@/lib/perfil/tipos"

const ORDEN: (keyof DatosPerfil)[] = ["telefono", "fechaNacimiento", "direccion"]
const idCampo = (c: keyof DatosPerfil) => `perfil-${c}`

/** Teléfono, fecha de nacimiento y dirección (D-425). El resto de los datos de la cuenta no se edita aquí. */
export function FormularioPerfil({ usuario }: { usuario: UsuarioPerfil }) {
  const router = useRouter()
  const [valores, setValores] = useState<DatosPerfil>(() => formularioPerfil(usuario))
  // Si cambian los datos guardados (tras guardar, o un cambio hecho en otra pestaña) se resincroniza sin remontar el formulario.
  const claveGuardada = JSON.stringify([usuario.telefono, usuario.fechaNacimiento, usuario.direccion])
  const [claveVista, setClaveVista] = useState(claveGuardada)
  if (claveVista !== claveGuardada) {
    setClaveVista(claveGuardada)
    setValores(formularioPerfil(usuario))
  }
  const [errores, setErrores] = useState<ErroresPerfil>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)
  const [exito, setExito] = useState(false)
  const [pendiente, iniciar] = useTransition()
  const resumen = useRef<HTMLDivElement>(null)

  function cambiar(campo: keyof DatosPerfil, valor: string) {
    setValores((v) => ({ ...v, [campo]: valor }))
    setExito(false)
    if (errores[campo]) setErrores((e) => ({ ...e, [campo]: undefined }))
  }

  function enviar(ev: React.FormEvent) {
    ev.preventDefault()
    setErrorGeneral(null)
    setExito(false)
    const nuevos = validarPerfil(valores)
    setErrores(nuevos)
    const primero = ORDEN.find((c) => nuevos[c])
    if (primero) {
      document.getElementById(idCampo(primero))?.focus()
      return
    }
    iniciar(async () => {
      const r = await guardarPerfilAction(valores)
      if (r.ok) {
        setExito(true)
        toast.success("Datos guardados.")
        router.refresh()
      } else {
        setErrorGeneral(r.mensaje)
        requestAnimationFrame(() => resumen.current?.focus())
      }
    })
  }

  const campoError = (c: keyof DatosPerfil) => {
    const id = idCampo(c)
    return { "aria-invalid": errores[c] ? true : undefined, "aria-describedby": errores[c] ? `${id}-ayuda ${id}-error` : `${id}-ayuda` } as const
  }
  const mensaje = (c: keyof DatosPerfil) =>
    errores[c] && (
      <p id={`${idCampo(c)}-error`} className="text-sm text-destructive">
        {errores[c]}
      </p>
    )

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-5" aria-label="Datos de contacto">
      {errorGeneral && (
        <div ref={resumen} tabIndex={-1} role="alert" className="rounded-xl border border-destructive/50 p-3 text-sm text-destructive outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <p className="font-medium">No se pudo guardar:</p>
          <p>{errorGeneral}</p>
        </div>
      )}
      <FieldGroup className="grid items-start gap-x-6 gap-y-5 md:grid-cols-2">
        <Field data-invalid={errores.telefono ? true : undefined}>
          <FieldLabel htmlFor={idCampo("telefono")}>
            Teléfono<span aria-hidden> *</span>
          </FieldLabel>
          <Input id={idCampo("telefono")} name="telefono" type="tel" autoComplete="tel" required value={valores.telefono} className="min-h-11" onChange={(e) => cambiar("telefono", e.target.value)} {...campoError("telefono")} />
          <FieldDescription id={`${idCampo("telefono")}-ayuda`}>Por ejemplo, +593 99 123 4567.</FieldDescription>
          {mensaje("telefono")}
        </Field>
        <Field data-invalid={errores.fechaNacimiento ? true : undefined}>
          <FieldLabel htmlFor={idCampo("fechaNacimiento")}>Fecha de nacimiento</FieldLabel>
          <Input id={idCampo("fechaNacimiento")} name="fechaNacimiento" type="date" autoComplete="bday" max={hoyIso()} value={valores.fechaNacimiento} className="min-h-11" onChange={(e) => cambiar("fechaNacimiento", e.target.value)} {...campoError("fechaNacimiento")} />
          <FieldDescription id={`${idCampo("fechaNacimiento")}-ayuda`}>Opcional; no puede ser una fecha futura.{usuario.fechaNacimiento ? ` Guardada: ${fechaVista(usuario.fechaNacimiento)}.` : ""}</FieldDescription>
          {mensaje("fechaNacimiento")}
        </Field>
        <Field data-invalid={errores.direccion ? true : undefined} className="md:col-span-2">
          <FieldLabel htmlFor={idCampo("direccion")}>Dirección</FieldLabel>
          <Textarea id={idCampo("direccion")} name="direccion" rows={3} autoComplete="street-address" value={valores.direccion} onChange={(e) => cambiar("direccion", e.target.value)} {...campoError("direccion")} />
          <FieldDescription id={`${idCampo("direccion")}-ayuda`}>Opcional, hasta {MAX_DIRECCION} caracteres.</FieldDescription>
          {mensaje("direccion")}
        </Field>
      </FieldGroup>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="min-h-11" disabled={pendiente}>
          {pendiente ? "Guardando…" : "Guardar datos"}
        </Button>
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {exito ? "Datos guardados." : ""}
        </p>
      </div>
    </form>
  )
}
