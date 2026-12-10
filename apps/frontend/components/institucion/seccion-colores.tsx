"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { AlertTriangle } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { guardarColoresAction } from "@/lib/institucion/actions"
import { avisoContraste, colorONulo, esColorValido } from "@/lib/institucion/tema"
import { esVersionObsoleta, MENSAJE_VERSION_OBSOLETA, type ConfiguracionAdministracion } from "@/lib/institucion/tipos"

/** Título de la tarjeta (en la página): recibe el foco tras guardar. */
export const ID_TITULO_COLORES = "titulo-colores"

const FORMATO = "Escribe el color con el formato #rrggbb, por ejemplo #0a3d62."

/** Un selector: `input type=color` y campo de texto sincronizados. Vacío = tema predeterminado. */
function SelectorColor({ id, etiqueta, ayuda, valor, error, alCambiar, muestraPredeterminada }: { id: string; etiqueta: string; ayuda: string; valor: string; error: string | null; alCambiar: (v: string) => void; muestraPredeterminada: string }) {
  const ayudaId = `${id}-ayuda`
  const errorId = `${id}-error`
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{etiqueta}</FieldLabel>
      <div className="flex items-center gap-2">
        <span className="relative size-11 shrink-0">
          <input
            type="color"
            aria-label={`${etiqueta}: selector de color`}
            value={esColorValido(valor) ? valor.toLowerCase() : "#000000"}
            onChange={(e) => alCambiar(e.target.value)}
            className="size-11 cursor-pointer rounded-xl border bg-transparent p-1"
          />
          {/* Sin color elegido, la muestra enseña el color del tema predeterminado (no el negro del selector nativo). */}
          {!esColorValido(valor) && <span aria-hidden="true" className={`pointer-events-none absolute inset-1 rounded-md ${muestraPredeterminada}`} />}
        </span>
        <Input
          id={id}
          value={valor}
          placeholder="Predeterminado"
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          className="min-h-11 max-w-40 font-mono"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${ayudaId} ${errorId}` : ayudaId}
          onChange={(e) => alCambiar(e.target.value.trim())}
        />
      </div>
      <FieldDescription id={ayudaId}>{ayuda}</FieldDescription>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </Field>
  )
}

/**
 * Colores institucionales (§3.3, D-368, D-386): color principal y acento opcional, con vista previa y aviso de contraste antes de
 * enviar. Sin colores se usa el tema predeterminado. El backend vuelve a validar formato y contraste.
 */
export function SeccionColores({ configuracion }: { configuracion: ConfiguracionAdministracion }) {
  const router = useRouter()
  const guardados = configuracion.colores
  const [principal, setPrincipal] = useState(guardados.principal ?? "")
  const [acento, setAcento] = useState(guardados.acento ?? "")
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null)
  const [obsoleta, setObsoleta] = useState(false)
  const [guardando, iniciar] = useTransition()

  const errorPrincipal = principal !== "" && !esColorValido(principal) ? FORMATO : null
  const errorAcento = acento !== "" && !esColorValido(acento) ? FORMATO : null
  const contraste = principal !== "" ? avisoContraste(principal) : null
  const cambio = (colorONulo(principal) ?? null) !== guardados.principal || (colorONulo(acento) ?? null) !== guardados.acento
  const hayGuardados = guardados.principal !== null || guardados.acento !== null
  const vistaPrincipal = colorONulo(principal)
  const vistaAcento = colorONulo(acento)

  function enviar(p: string | null, a: string | null, mensaje: string) {
    setErrorEnvio(null)
    iniciar(async () => {
      const r = await guardarColoresAction(configuracion.version, p, a)
      if (r.ok) {
        toast.success(mensaje)
        router.refresh()
        document.getElementById(ID_TITULO_COLORES)?.focus()
      } else if (esVersionObsoleta(r.error)) setObsoleta(true)
      else setErrorEnvio(r.mensaje)
    })
  }

  function restablecer() {
    setPrincipal("")
    setAcento("")
    if (hayGuardados) enviar(null, null, "Colores restablecidos: se usa el tema predeterminado.")
  }

  return (
    <form
      className="flex flex-col gap-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (errorPrincipal || errorAcento || contraste) return
        enviar(colorONulo(principal), colorONulo(acento), "Colores guardados.")
      }}
    >
      {obsoleta && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>La configuración cambió</AlertTitle>
          <AlertDescription>
            <p>{MENSAJE_VERSION_OBSOLETA}</p>
            <Button
              type="button"
              variant="outline"
              className="mt-2 min-h-11 w-fit"
              onClick={() => {
                setObsoleta(false)
                router.refresh()
              }}
            >
              Recargar la versión actual
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <SelectorColor
          id="color-principal"
          etiqueta="Color principal"
          muestraPredeterminada="bg-primary"
          ayuda="Botones, enlaces, menú activo, foco y primer color de los gráficos. Vacío: tema predeterminado."
          valor={principal}
          error={errorPrincipal}
          alCambiar={setPrincipal}
        />
        <SelectorColor
          id="color-acento"
          etiqueta="Color de acento (opcional)"
          muestraPredeterminada="bg-accent"
          ayuda="Fondos suaves de resaltado. Se suaviza automáticamente para mantener la legibilidad."
          valor={acento}
          error={errorAcento}
          alCambiar={setAcento}
        />
      </div>

      {contraste && (
        <Alert variant="destructive" role="alert">
          <AlertTriangle />
          <AlertTitle>Contraste insuficiente</AlertTitle>
          <AlertDescription>{contraste}</AlertDescription>
        </Alert>
      )}

      <section aria-labelledby="colores-vista-titulo" className="flex flex-col gap-2">
        <h3 id="colores-vista-titulo" className="text-sm font-medium">
          Vista previa
        </h3>
        <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-muted/30 p-4">
          <span
            className={`inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-medium ${vistaPrincipal ? "" : "bg-primary text-primary-foreground"}`}
            style={vistaPrincipal ? { backgroundColor: vistaPrincipal, color: "#ffffff" } : undefined}
            aria-hidden="true"
          >
            {vistaPrincipal ? "Botón de ejemplo" : "Botón (tema predeterminado)"}
          </span>
          <span className={`text-sm underline underline-offset-4 ${vistaPrincipal ? "" : "text-primary"}`} style={vistaPrincipal ? { color: vistaPrincipal } : undefined} aria-hidden="true">
            Enlace de ejemplo
          </span>
          {vistaAcento && (
            <span className="rounded-md px-3 py-1.5 text-sm" style={{ backgroundColor: `oklch(from ${vistaAcento} 0.94 min(c, 0.04) h)` }} aria-hidden="true">
              Resaltado suave
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{cambio ? "Todavía no se guardó: confirma con «Guardar colores». " : ""}El tema oscuro conserva el tono con la claridad del tema predeterminado.</p>
      </section>

      {errorEnvio && (
        <div role="alert" className="rounded-xl border border-destructive/50 p-3 text-sm text-destructive">
          {errorEnvio}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={guardando || !cambio || !!errorPrincipal || !!errorAcento || !!contraste}>
          {guardando ? "Guardando…" : "Guardar colores"}
        </Button>
        <Button type="button" variant="outline" className="h-auto min-h-11 w-full whitespace-normal sm:w-auto" disabled={guardando || (!hayGuardados && principal === "" && acento === "")} onClick={restablecer}>
          Restablecer colores predeterminados
        </Button>
      </div>
    </form>
  )
}
