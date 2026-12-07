"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { AlertTriangle, Info, Sparkles } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { guardarRetencionAction } from "@/lib/retencion/actions"
import {
  AYUDA_PLAZO,
  CLAVES_PLAZO,
  esVersionObsoleta,
  ETIQUETA_PLAZO,
  MENSAJE_VERSION_OBSOLETA,
  plazosDesde,
  requiereConfirmacion,
  TEXTO_AVISO_APLICAR,
  textoPlazo,
  validarPlazosFormulario,
  valoresDesde,
  type ClavePlazo,
  type ConfiguracionRetencion,
  type ErroresPlazos,
  type ValoresFormulario,
} from "@/lib/retencion/tipos"

/** Título de la tarjeta (en la página): recibe el foco tras guardar. */
export const ID_TITULO_PLAZOS = "titulo-plazos-retencion"

const idCampo = (c: ClavePlazo) => `retencion-${c}`

/**
 * Plazos de retención por tipo de dato (D-401). Reemplazo completo con la versión leída: si otro administrador guardó antes,
 * se avisa y se ofrece recargar. «Aplicar la retención» pide una confirmación explícita porque borra de forma definitiva.
 */
export function FormularioRetencion({ configuracion }: { configuracion: ConfiguracionRetencion }) {
  const router = useRouter()
  const [valores, setValores] = useState<ValoresFormulario>(() => valoresDesde(configuracion.plazos))
  const [aplicar, setAplicar] = useState(configuracion.aplicar)
  const [errores, setErrores] = useState<ErroresPlazos>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)
  const [obsoleta, setObsoleta] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [entiendo, setEntiendo] = useState(false)
  const [pendiente, iniciar] = useTransition()
  const resumen = useRef<HTMLDivElement>(null)

  const camposConError = CLAVES_PLAZO.filter((c) => errores[c])
  const hayResumen = camposConError.length > 0 || errorGeneral !== null
  const { rangos, sugeridos } = configuracion

  function enfocarResumen() {
    requestAnimationFrame(() => resumen.current?.focus())
  }

  function cambiarTexto(c: ClavePlazo, texto: string) {
    setValores((v) => ({ ...v, [c]: { ...v[c], texto } }))
    if (errores[c]) setErrores((e) => ({ ...e, [c]: undefined }))
  }

  function alternarConservar(c: ClavePlazo, conservar: boolean) {
    setValores((v) => ({ ...v, [c]: { conservar, texto: conservar ? "" : v[c].texto || String(sugeridos[c] ?? rangos[c].min) } }))
    if (errores[c]) setErrores((e) => ({ ...e, [c]: undefined }))
  }

  function usarSugerido(c: ClavePlazo) {
    const s = sugeridos[c]
    setValores((v) => ({ ...v, [c]: s === null ? { conservar: true, texto: "" } : { conservar: false, texto: String(s) } }))
    if (errores[c]) setErrores((e) => ({ ...e, [c]: undefined }))
    document.getElementById(idCampo(c))?.focus()
  }

  /** Valida y, si hace falta, pide la confirmación antes de guardar. */
  function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErrorGeneral(null)
    const nuevos = validarPlazosFormulario(valores, rangos)
    setErrores(nuevos)
    if (Object.values(nuevos).some(Boolean)) {
      enfocarResumen()
      return
    }
    if (requiereConfirmacion(configuracion, { aplicar, plazos: plazosDesde(valores) })) {
      setEntiendo(false)
      setConfirmando(true)
      return
    }
    guardar()
  }

  function guardar() {
    iniciar(async () => {
      const r = await guardarRetencionAction(configuracion.version, aplicar, plazosDesde(valores))
      setConfirmando(false)
      if (r.ok) {
        toast.success("Configuración de retención guardada.")
        router.refresh()
        document.getElementById(ID_TITULO_PLAZOS)?.focus()
      } else if (esVersionObsoleta(r.error)) {
        setObsoleta(true)
      } else {
        setErrorGeneral(r.mensaje)
        enfocarResumen()
      }
    })
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-5" aria-label="Plazos de retención">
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

      {hayResumen && (
        <div ref={resumen} tabIndex={-1} role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <p className="font-medium">{camposConError.length > 0 ? `Corrige ${camposConError.length === 1 ? "este plazo" : "estos plazos"} para guardar:` : "No se pudo guardar:"}</p>
          {camposConError.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {camposConError.map((c) => (
                <li key={c}>
                  <a
                    href={`#${idCampo(c)}`}
                    className="underline underline-offset-2"
                    onClick={(ev) => {
                      ev.preventDefault()
                      document.getElementById(idCampo(c))?.focus()
                    }}
                  >
                    {ETIQUETA_PLAZO[c]}
                  </a>
                  : {errores[c]}
                </li>
              ))}
            </ul>
          ) : (
            <p>{errorGeneral}</p>
          )}
        </div>
      )}

      <FieldGroup>
        {CLAVES_PLAZO.map((c) => {
          const id = idCampo(c)
          const v = valores[c]
          const error = errores[c]
          const { min, max, unidad } = rangos[c]
          const descritoPor = error ? `${id}-ayuda ${id}-error` : `${id}-ayuda`
          return (
            <Field key={c} data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor={id}>{ETIQUETA_PLAZO[c]}</FieldLabel>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="flex items-center gap-2">
                  <Input
                    id={id}
                    name={c}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={v.texto}
                    disabled={v.conservar || pendiente}
                    placeholder={v.conservar ? "Sin plazo" : undefined}
                    className="min-h-11 w-28"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={descritoPor}
                    onChange={(e) => cambiarTexto(c, e.target.value)}
                  />
                  <span className="text-sm text-muted-foreground">{unidad}</span>
                </div>
                <label htmlFor={`${id}-conservar`} className="flex min-h-11 items-center gap-2 text-sm">
                  <Checkbox id={`${id}-conservar`} checked={v.conservar} disabled={pendiente} onCheckedChange={(x) => alternarConservar(c, Boolean(x))} />
                  Conservar (sin plazo)
                </label>
                <Button type="button" variant="outline" className="min-h-11 w-fit" disabled={pendiente} onClick={() => usarSugerido(c)} aria-label={`Usar el valor sugerido para ${ETIQUETA_PLAZO[c].toLowerCase()}: ${textoPlazo(sugeridos[c], unidad)}`}>
                  <Sparkles data-icon="inline-start" />
                  Usar el sugerido ({textoPlazo(sugeridos[c], unidad)})
                </Button>
              </div>
              <FieldDescription id={`${id}-ayuda`}>
                {AYUDA_PLAZO[c]} Rango permitido: de {min} a {max} {unidad}.
              </FieldDescription>
              {error && (
                <p id={`${id}-error`} className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </Field>
          )
        })}
      </FieldGroup>

      <div className="flex flex-col gap-3 rounded-lg border p-3">
        <div className="flex items-start gap-3">
          <Switch id="retencion-aplicar" checked={aplicar} disabled={pendiente} onCheckedChange={(x) => setAplicar(Boolean(x))} aria-describedby="retencion-aplicar-ayuda" className="mt-1.5" />
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="retencion-aplicar" className="flex min-h-8 items-center text-sm font-medium">
              Aplicar la retención: {aplicar ? "activada" : "desactivada"}
            </label>
            <p id="retencion-aplicar-ayuda" className="text-sm text-muted-foreground">
              {aplicar ? "La tarea diaria aplicará los plazos guardados." : "Mientras esté desactivada no se borra ni se anonimiza nada, aunque haya plazos."} {TEXTO_AVISO_APLICAR}
            </p>
          </div>
        </div>
        {aplicar && CLAVES_PLAZO.every((c) => valores[c].conservar) && (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            Sin ningún plazo, aunque la retención esté activada no se borrará nada.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {configuracion.actualizadoPor ? `Última modificación el ${configuracion.actualizadoEn.texto} por ${configuracion.actualizadoPor}.` : `Última modificación el ${configuracion.actualizadoEn.texto}.`} Hora de Ecuador.
        </p>
        <Button type="submit" className="min-h-11" disabled={pendiente}>
          {pendiente && !confirmando ? "Guardando…" : "Guardar configuración"}
        </Button>
      </div>

      <AlertDialog open={confirmando} onOpenChange={(o) => !o && !pendiente && setConfirmando(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Aplicar la retención?</AlertDialogTitle>
            <AlertDialogDescription>{TEXTO_AVISO_APLICAR} Revisa antes la vista previa de lo que se borraría hoy.</AlertDialogDescription>
          </AlertDialogHeader>
          <label htmlFor="retencion-entiendo" className="flex min-h-11 items-start gap-2 text-sm">
            <Checkbox id="retencion-entiendo" checked={entiendo} onCheckedChange={(x) => setEntiendo(Boolean(x))} className="mt-0.5" />
            Entiendo que los datos que superen los plazos se borrarán de forma definitiva.
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pendiente}>Cancelar</AlertDialogCancel>
            <Button variant="destructive" className="min-h-11" disabled={!entiendo || pendiente} onClick={guardar}>
              {pendiente ? "Guardando…" : "Guardar y aplicar la retención"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  )
}
