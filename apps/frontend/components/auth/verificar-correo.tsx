"use client"

import Link from "next/link"
import { useActionState } from "react"
import { AlertCircle, CircleCheck, MailCheck } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { reenviarVerificacionAction, verificarCorreoAction, type EstadoSimple } from "@/lib/registro/actions"

/**
 * El enlace del correo no confirma la cuenta al abrirse: algunos clientes de correo abren los
 * enlaces automáticamente y gastarían el token. La persona confirma con un botón.
 */
export function VerificarCorreo({ token }: { token?: string }) {
  const [estado, verificar, pendiente] = useActionState<EstadoSimple, FormData>(verificarCorreoAction, {})

  if (estado.ok) {
    return (
      <Card>
        <CardHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-success/12 text-success">
            <CircleCheck aria-hidden />
          </div>
          <CardTitle>Correo confirmado</CardTitle>
          <CardDescription aria-live="polite">{estado.mensaje}</CardDescription>
        </CardHeader>
        <CardFooter>
          <Button render={<Link href="/login" />}>Iniciar sesión</Button>
        </CardFooter>
      </Card>
    )
  }

  return (
    <>
      {token && (
        <Card>
          <CardHeader>
            <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <MailCheck aria-hidden />
            </div>
            <CardTitle>Confirma tu correo electrónico</CardTitle>
            <CardDescription>Pulsa el botón para activar tu cuenta de postulante.</CardDescription>
          </CardHeader>
          <form action={verificar}>
            <CardContent>
              <input type="hidden" name="token" value={token} />
              {estado.error && (
                <Alert variant="destructive" aria-live="assertive">
                  <AlertCircle />
                  <AlertTitle>No pudimos confirmar tu correo</AlertTitle>
                  <AlertDescription>{estado.error}</AlertDescription>
                </Alert>
              )}
            </CardContent>
            <CardFooter>
              <Button type="submit" disabled={pendiente}>
                {pendiente ? "Confirmando…" : "Confirmar mi correo"}
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}
      {(!token || estado.error) && <PedirEnlace />}
    </>
  )
}

function PedirEnlace() {
  const [estado, reenviar, pendiente] = useActionState<EstadoSimple, FormData>(reenviarVerificacionAction, {})

  return (
    <Card>
      <CardHeader>
        <CardTitle>¿Necesitas otro enlace?</CardTitle>
        <CardDescription>
          Escribe el correo con el que te registraste y te enviaremos un enlace nuevo. El anterior dejará de servir.
        </CardDescription>
      </CardHeader>
      <form action={reenviar}>
        <CardContent className="flex flex-col gap-3">
          <Field data-invalid={Boolean(estado.error)}>
            <FieldLabel htmlFor="correo-reenvio">Correo electrónico</FieldLabel>
            <Input id="correo-reenvio" name="correo" type="email" autoComplete="email" maxLength={254} required />
          </Field>
          {estado.ok && (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {estado.mensaje}
            </p>
          )}
          {estado.error && (
            <p className="text-sm text-destructive" role="alert">
              {estado.error}
            </p>
          )}
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" disabled={pendiente}>
            {pendiente ? "Enviando…" : "Enviar enlace nuevo"}
          </Button>
          <Button variant="ghost" render={<Link href="/login" />}>
            Volver a iniciar sesión
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}
