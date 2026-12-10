"use client"

import Link from "next/link"
import { useActionState, useEffect, useRef, useState } from "react"
import { AlertTriangle, ArrowBigUp, ArrowRight, Eye, EyeOff, FlaskConical, Loader2, LockKeyhole, LogOut, Mail, UserRound } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ToneBadge } from "@/components/status/status-badge"
import { etiquetaRol } from "@/lib/access"
import { cambiarCuentaDemoAction, cerrarSesionAction, iniciarSesionAction, type EstadoLogin } from "@/lib/auth/actions"
import type { ModoAuth } from "@/lib/auth/constants"
import { botonListo, inicialesDeCorreo } from "@/lib/auth/login-ui"
import type { Role, Usuario } from "@/lib/types"

interface SesionActual {
  cuentaId: string
  nombre: string
  rol: Role
  inicio: string
}

/** Avatar en cápsula: icono neutro hasta que se escribe el correo; luego las iniciales sobre la gota. Es decorativo. */
function AvatarCorreo({ iniciales }: { iniciales: string }) {
  return (
    <span aria-hidden className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-(--borde-especular) bg-(--superficie-esmerilada) text-muted-foreground shadow-1">
      <UserRound className="size-5" />
      <span
        className={`absolute inset-0 flex items-center justify-center bg-linear-to-b from-(--gota-inicio) to-(--gota-fin) font-semibold text-primary-foreground shadow-[inset_0_1px_0_oklch(1_0_0/0.4)] transition-opacity duration-300 dark:from-(--gota-liquido-inicio) dark:to-(--gota-liquido-fin) dark:text-(--gota-texto) ${iniciales ? "opacity-100" : "opacity-0"}`}
      >
        {iniciales && (
          <span key={iniciales} className="portada-marca cifras">
            {iniciales}
          </span>
        )}
      </span>
    </span>
  )
}

export function LoginForm({
  siguiente,
  modo,
  cuentas,
  sesionActual,
}: {
  siguiente?: string
  modo: ModoAuth
  cuentas: Usuario[]
  sesionActual: SesionActual | null
}) {
  const [estado, accion, pendiente] = useActionState<EstadoLogin, FormData>(iniciarSesionAction, {})
  const [email, setEmail] = useState("")
  const [hayContrasena, setHayContrasena] = useState(false)
  const [verContrasena, setVerContrasena] = useState(false)
  const [mayusculas, setMayusculas] = useState(false)
  const tarjeta = useRef<HTMLDivElement>(null)
  const demo = modo === "demo"
  const disponible = modo !== "no-disponible"
  const listo = disponible && botonListo({ correo: email, contrasena: hayContrasena ? "x" : "", exigeContrasena: modo === "backend" })

  // Error de credenciales: la tarjeta se sacude una vez (breve) salvo que se pidiera menos movimiento.
  useEffect(() => {
    if (!estado.error || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const x = (n: number) => ({ transform: `translateX(${n}px)` })
    tarjeta.current?.animate([x(0), x(-9), x(8), x(-5), x(3), x(0)], { duration: 280, easing: "ease-out" })
  }, [estado])

  return (
    <>
      {sesionActual && (
        <Alert>
          <LogOut />
          <AlertTitle>Ya tienes una sesión activa</AlertTitle>
          <AlertDescription>
            <p>
              Estás dentro como <strong>{sesionActual.nombre}</strong> ({etiquetaRol[sesionActual.rol]}).
              {demo && " Para probar otro rol, elige otra cuenta de demostración abajo o cierra la sesión."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" render={<Link href={sesionActual.inicio} />}>
                Continuar
              </Button>
              <form action={cerrarSesionAction}>
                <Button size="sm" variant="outline" type="submit">
                  Cerrar sesión
                </Button>
              </form>
            </div>
          </AlertDescription>
        </Alert>
      )}

      <Card ref={tarjeta}>
        <CardHeader>
          <div className="flex items-center gap-3.5">
            <AvatarCorreo iniciales={inicialesDeCorreo(email)} />
            <div className="grid gap-0.5">
              <CardTitle className="text-xl">Iniciar sesión</CardTitle>
              <CardDescription>Accede con tu correo electrónico.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <form action={accion} onReset={() => setHayContrasena(false)}>
          <CardContent className="flex flex-col gap-4">
            {modo === "backend" ? null : demo ? (
              <Alert>
                <FlaskConical />
                <AlertTitle>Modo demostración</AlertTitle>
                <AlertDescription>
                  Esta versión no tiene backend: la cuenta se identifica solo por el correo y no se valida la contraseña.
                  Solo para desarrollo.
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>Autenticación no disponible</AlertTitle>
                <AlertDescription>El proveedor de autenticación no está configurado en este entorno.</AlertDescription>
              </Alert>
            )}
            <input type="hidden" name="next" value={siguiente ?? ""} />
            <FieldGroup>
              <Field data-invalid={Boolean(estado.error)}>
                <FieldLabel htmlFor="email">Correo electrónico</FieldLabel>
                <div className="acceso-campo group/campo relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within/campo:text-primary" aria-hidden />
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    inputMode="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="tu@correo.example"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={Boolean(estado.error)}
                    disabled={!disponible}
                    className="h-11 pl-11"
                    required
                  />
                </div>
                {estado.error && <FieldError>{estado.error}</FieldError>}
                {estado.codigo === "correo-no-verificado" && (
                  <FieldDescription>
                    <Link href="/verificar-correo" className="text-foreground underline underline-offset-4">
                      Reenviar el correo de confirmación
                    </Link>
                  </FieldDescription>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="contrasena">Contraseña</FieldLabel>
                <div className="acceso-campo group/campo relative">
                  <LockKeyhole className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within/campo:text-primary" aria-hidden />
                  <Input
                    id="contrasena"
                    name="contrasena"
                    type={verContrasena ? "text" : "password"}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    spellCheck={false}
                    onChange={(e) => setHayContrasena(e.target.value.length > 0)}
                    onKeyDown={(e) => setMayusculas(e.getModifierState("CapsLock"))}
                    onKeyUp={(e) => setMayusculas(e.getModifierState("CapsLock"))}
                    onBlur={() => setMayusculas(false)}
                    disabled={!disponible}
                    className="h-11 pr-12 pl-11"
                    required={modo === "backend"}
                  />
                  <button
                    type="button"
                    onClick={() => setVerContrasena((v) => !v)}
                    aria-label="Mostrar contraseña"
                    aria-pressed={verContrasena}
                    disabled={!disponible}
                    className="absolute top-1/2 right-1.5 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-[color,background-color,transform] duration-150 outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 sin-movimiento:active:scale-100 disabled:opacity-50"
                  >
                    {verContrasena ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                  </button>
                </div>
                <div aria-live="polite">
                  {mayusculas && (
                    <p className="portada-entra flex items-center gap-1.5 text-sm font-medium text-[#8A4B0B] dark:text-[#F7D3A0]">
                      <ArrowBigUp className="size-4 shrink-0" aria-hidden />
                      Bloq Mayús está activado
                    </p>
                  )}
                </div>
                {demo && <FieldDescription>No se valida en modo demostración.</FieldDescription>}
              </Field>
            </FieldGroup>
          </CardContent>
          <CardFooter className="flex flex-col items-stretch gap-3">
            <Button
              type="submit"
              variant="outline"
              size="lg"
              data-listo={listo}
              aria-busy={pendiente}
              disabled={!disponible || pendiente}
              className={`group/ingresar relative h-12 overflow-hidden border-input bg-(--superficie-esmerilada) text-base text-foreground shadow-1 transition-colors duration-300 hover:brightness-100 data-[listo=true]:border-transparent data-[listo=true]:text-primary-foreground dark:data-[listo=true]:text-(--gota-texto) sin-transparencia:bg-(--superficie-opaca) ${pendiente ? "disabled:opacity-100" : ""}`}
            >
              <span
                aria-hidden
                className="absolute inset-0 origin-left scale-x-0 bg-linear-to-b from-(--gota-inicio) to-(--gota-fin) shadow-[inset_0_1px_0_oklch(1_0_0/0.4)] transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-data-[listo=true]/button:scale-x-100 dark:from-(--gota-liquido-inicio) dark:to-(--gota-liquido-fin) sin-movimiento:transition-none"
              />
              <span className="relative flex items-center gap-2">
                {pendiente ? (
                  <>
                    <Loader2 className="animate-spin sin-movimiento:animate-none" aria-hidden />
                    Ingresando…
                  </>
                ) : (
                  <>
                    Ingresar
                    <ArrowRight className="transition-transform duration-200 group-hover/ingresar:translate-x-0.5" aria-hidden />
                  </>
                )}
              </span>
            </Button>
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
              <Link href="/recuperar-contrasena" className="text-muted-foreground hover:underline">
                ¿Olvidaste tu contraseña?
              </Link>
              <Link href="/catalogo" className="text-muted-foreground hover:underline">
                Ver convocatorias
              </Link>
            </div>
            <div className="-mx-(--card-spacing) -mb-(--card-spacing) mt-1 border-t border-border/70 px-(--card-spacing) py-4 text-center text-sm text-muted-foreground">
              ¿Aún no tienes cuenta?{" "}
              <Link href="/registro" className="font-medium text-primary underline-offset-4 hover:underline">
                Crear cuenta de postulante
              </Link>
            </div>
          </CardFooter>
        </form>
      </Card>

      {demo && cuentas.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Cuentas de demostración</CardTitle>
            <CardDescription>
              Entra con un clic para probar cada rol. Solo disponible en el entorno local de demostración.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y">
              {cuentas.map((c) => {
                const activa = c.estado === "activo"
                const actual = sesionActual?.cuentaId === c.id
                return (
                  <li key={c.id}>
                    <form action={cambiarCuentaDemoAction.bind(null, c.id)}>
                      <button
                        type="submit"
                        className="flex w-full flex-wrap items-center gap-2 py-2.5 text-left text-sm hover:bg-foreground/5 focus-visible:outline-2 disabled:opacity-60"
                        disabled={!activa}
                        aria-label={`Entrar como ${c.nombre}`}
                      >
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate font-medium">{c.nombre}</span>
                          <span className="truncate text-xs text-muted-foreground">{c.email}</span>
                        </span>
                        <span className="flex flex-wrap justify-end gap-1">
                          {c.roles.map((r) => (
                            <ToneBadge key={r} tone="info">
                              {etiquetaRol[r]}
                            </ToneBadge>
                          ))}
                          {c.protegida && <ToneBadge tone="neutral">Cuenta protegida</ToneBadge>}
                          {actual && <ToneBadge tone="success">Sesión actual</ToneBadge>}
                          {!activa && <ToneBadge tone="danger">Desactivada</ToneBadge>}
                        </span>
                      </button>
                    </form>
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </>
  )
}
