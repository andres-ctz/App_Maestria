"use client"

import Link from "next/link"
import { useActionState } from "react"
import { AlertCircle, CircleCheck, KeyRound, MailCheck } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { nuevaContrasenaAction, recuperarContrasenaAction, type EstadoSimple } from "@/lib/registro/actions"

function Icono({ children, tono = "primary" }: { children: React.ReactNode; tono?: "primary" | "success" }) {
  return (
    <div
      className={
        tono === "success"
          ? "mb-2 flex size-10 items-center justify-center rounded-full bg-success/12 text-success"
          : "mb-2 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary"
      }
    >
      {children}
    </div>
  )
}

/** «¿Olvidaste tu contraseña?» (§2.8). El mensaje es el mismo exista o no la cuenta. */
export function RecuperarContrasena() {
  const [estado, accion, pendiente] = useActionState<EstadoSimple, FormData>(recuperarContrasenaAction, {})

  if (estado.ok) {
    return (
      <Card>
        <CardHeader>
          <Icono>
            <MailCheck aria-hidden />
          </Icono>
          <CardTitle>Revisa tu correo</CardTitle>
          <CardDescription aria-live="polite">{estado.mensaje}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          El enlace vence en 1 hora y solo sirve una vez. Al cambiar la contraseña se cerrarán las sesiones abiertas.
        </CardContent>
        <CardFooter>
          <Button variant="outline" render={<Link href="/login" />}>
            Volver a iniciar sesión
          </Button>
        </CardFooter>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <Icono>
          <KeyRound aria-hidden />
        </Icono>
        <CardTitle>Recuperar contraseña</CardTitle>
        <CardDescription>Escribe el correo de tu cuenta y te enviaremos un enlace para crear una contraseña nueva.</CardDescription>
      </CardHeader>
      <form action={accion}>
        <CardContent className="flex flex-col gap-3">
          <Field data-invalid={Boolean(estado.error)}>
            <FieldLabel htmlFor="correo-recuperacion">Correo electrónico</FieldLabel>
            <Input id="correo-recuperacion" name="correo" type="email" autoComplete="email" maxLength={254} required />
          </Field>
          {estado.error && (
            <p className="text-sm text-destructive" role="alert">
              {estado.error}
            </p>
          )}
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pendiente}>
            {pendiente ? "Enviando…" : "Enviar enlace"}
          </Button>
          <Button variant="ghost" render={<Link href="/login" />}>
            Volver a iniciar sesión
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

/** Crear contraseña con el enlace del correo: activación de una cuenta institucional o recuperación. */
export function NuevaContrasena({ token }: { token?: string }) {
  const [estado, accion, pendiente] = useActionState<EstadoSimple, FormData>(nuevaContrasenaAction, {})

  if (estado.ok) {
    return (
      <Card>
        <CardHeader>
          <Icono tono="success">
            <CircleCheck aria-hidden />
          </Icono>
          <CardTitle>Contraseña guardada</CardTitle>
          <CardDescription aria-live="polite">{estado.mensaje}</CardDescription>
        </CardHeader>
        <CardFooter>
          <Button render={<Link href="/login" />}>Iniciar sesión</Button>
        </CardFooter>
      </Card>
    )
  }

  if (!token) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Enlace no válido</CardTitle>
          <CardDescription>
            Abre el enlace completo que recibiste por correo. Si venció, pide uno nuevo desde «¿Olvidaste tu contraseña?».
          </CardDescription>
        </CardHeader>
        <CardFooter className="flex flex-wrap gap-2">
          <Button render={<Link href="/recuperar-contrasena" />}>Pedir un enlace nuevo</Button>
          <Button variant="ghost" render={<Link href="/login" />}>
            Volver a iniciar sesión
          </Button>
        </CardFooter>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <Icono>
          <KeyRound aria-hidden />
        </Icono>
        <CardTitle>Crea tu contraseña</CardTitle>
        <CardDescription>Elige una contraseña que solo tú conozcas.</CardDescription>
      </CardHeader>
      <form action={accion}>
        <CardContent className="flex flex-col gap-4">
          <input type="hidden" name="token" value={token} />
          {estado.error && (
            <Alert variant="destructive" aria-live="assertive">
              <AlertCircle />
              <AlertTitle>No se guardó la contraseña</AlertTitle>
              <AlertDescription>
                {estado.error}{" "}
                {/venció|no es válido/i.test(estado.error) && (
                  <Link href="/recuperar-contrasena" className="underline underline-offset-4">
                    Pedir un enlace nuevo
                  </Link>
                )}
              </AlertDescription>
            </Alert>
          )}
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="contrasena-nueva">Contraseña nueva</FieldLabel>
              <Input id="contrasena-nueva" name="contrasena" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
              <FieldDescription>Al menos 8 caracteres, con mayúsculas, minúsculas y números.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="contrasena-confirmacion">Repite la contraseña</FieldLabel>
              <Input
                id="contrasena-confirmacion"
                name="confirmacion"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
              />
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={pendiente}>
            {pendiente ? "Guardando…" : "Guardar contraseña"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}
