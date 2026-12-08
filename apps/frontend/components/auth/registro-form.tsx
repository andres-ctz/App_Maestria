"use client"

import Link from "next/link"
import { useActionState, useState } from "react"
import { AlertCircle, MailCheck } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { registrarAction, reenviarVerificacionAction, type EstadoRegistro, type EstadoSimple } from "@/lib/registro/actions"

const tiposIdentificacion = [
  { label: "Cédula", value: "cedula" },
  { label: "Pasaporte", value: "pasaporte" },
]

export function RegistroForm() {
  const [estado, accion, pendiente] = useActionState<EstadoRegistro, FormData>(registrarAction, {})
  const [tipo, setTipo] = useState(estado.valores?.tipoIdentificacion ?? "cedula")

  if (estado.ok) return <RegistroEnviado correo={estado.correo ?? ""} mensaje={estado.mensaje ?? ""} />

  const v = estado.valores ?? {}

  return (
    <Card>
      <CardHeader>
        <CardTitle>Crear cuenta de postulante</CardTitle>
        <CardDescription>
          Con esta cuenta podrás postular a las convocatorias y seguir tu proceso. Las cuentas del personal las crea la
          institución.
        </CardDescription>
      </CardHeader>
      <form action={accion}>
        <CardContent className="flex flex-col gap-4">
          {estado.error && (
            <Alert variant="destructive" aria-live="assertive">
              <AlertCircle />
              <AlertTitle>No pudimos crear la cuenta</AlertTitle>
              <AlertDescription>{estado.error}</AlertDescription>
            </Alert>
          )}
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="nombres">Nombres</FieldLabel>
                <Input id="nombres" name="nombres" autoComplete="given-name" defaultValue={v.nombres} maxLength={100} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="apellidos">Apellidos</FieldLabel>
                <Input id="apellidos" name="apellidos" autoComplete="family-name" defaultValue={v.apellidos} maxLength={100} required />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
              <Field>
                <FieldLabel htmlFor="tipo-identificacion">Identificación</FieldLabel>
                <Select items={tiposIdentificacion} name="tipoIdentificacion" value={tipo} onValueChange={(t) => setTipo((t as string) ?? "cedula")}>
                  <SelectTrigger id="tipo-identificacion" className="w-full">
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
                <FieldLabel htmlFor="numero-identificacion">Número</FieldLabel>
                <Input
                  id="numero-identificacion"
                  name="numeroIdentificacion"
                  inputMode={tipo === "cedula" ? "numeric" : "text"}
                  defaultValue={v.numeroIdentificacion}
                  maxLength={20}
                  required
                />
                <FieldDescription>{tipo === "cedula" ? "10 dígitos." : "Entre 5 y 20 letras o números."}</FieldDescription>
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="correo">Correo electrónico</FieldLabel>
                <Input id="correo" name="correo" type="email" autoComplete="email" defaultValue={v.correo} maxLength={254} required />
                <FieldDescription>Será tu usuario para iniciar sesión.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="telefono">Teléfono</FieldLabel>
                <Input
                  id="telefono"
                  name="telefono"
                  type="tel"
                  autoComplete="tel"
                  placeholder="+593 99 123 4567"
                  defaultValue={v.telefono}
                  maxLength={20}
                  required
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="contrasena">Contraseña</FieldLabel>
                <Input id="contrasena" name="contrasena" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
                <FieldDescription>Al menos 8 caracteres, con mayúsculas, minúsculas y números.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="confirmacion">Repite la contraseña</FieldLabel>
                <Input id="confirmacion" name="confirmacion" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
              </Field>
            </div>
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex flex-col items-stretch gap-3">
          <Button type="submit" disabled={pendiente}>
            {pendiente ? "Creando cuenta…" : "Crear cuenta"}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            ¿Ya tienes cuenta?{" "}
            <Link href="/login" className="text-foreground underline-offset-4 hover:underline">
              Inicia sesión
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  )
}

function RegistroEnviado({ correo, mensaje }: { correo: string; mensaje: string }) {
  const [reenvio, reenviar, pendiente] = useActionState<EstadoSimple, FormData>(reenviarVerificacionAction, {})

  return (
    <Card>
      <CardHeader>
        <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MailCheck aria-hidden />
        </div>
        <CardTitle>Revisa tu correo</CardTitle>
        <CardDescription aria-live="polite">{mensaje}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
        <p>
          Abre el enlace que enviamos a <strong className="text-foreground">{correo}</strong> para activar tu cuenta. Hasta
          entonces no podrás iniciar sesión.
        </p>
        {reenvio.mensaje && <p aria-live="polite">{reenvio.ok ? "Te enviamos un correo nuevo." : reenvio.mensaje}</p>}
        {reenvio.error && (
          <p className="text-destructive" role="alert">
            {reenvio.error}
          </p>
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <form action={reenviar}>
          <input type="hidden" name="correo" value={correo} />
          <Button type="submit" variant="outline" disabled={pendiente}>
            {pendiente ? "Enviando…" : "Reenviar el correo"}
          </Button>
        </form>
        <Button variant="ghost" render={<Link href="/login" />}>
          Ir a iniciar sesión
        </Button>
      </CardFooter>
    </Card>
  )
}
