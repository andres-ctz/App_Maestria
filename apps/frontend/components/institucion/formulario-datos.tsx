"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { AlertTriangle, Info } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { guardarDatosAction } from "@/lib/institucion/actions"
import {
  esVersionObsoleta,
  formularioDesde,
  MENSAJE_VERSION_OBSOLETA,
  validarFormulario,
  type CampoFormulario,
  type ConfiguracionAdministracion,
  type DatosFormulario,
  type ErroresFormulario,
} from "@/lib/institucion/tipos"

interface Definicion {
  campo: CampoFormulario
  etiqueta: string
  ayuda: string
  tipo?: "text" | "email" | "tel" | "url"
  autoComplete?: string
  largo?: boolean
  obligatorio?: boolean
}

const CAMPOS: Definicion[] = [
  { campo: "nombre", etiqueta: "Nombre de la institución", ayuda: "Entre 2 y 150 caracteres. Aparece en el menú, el inicio de sesión, el título de la página y los documentos.", obligatorio: true, autoComplete: "organization" },
  { campo: "unidad", etiqueta: "Unidad o dependencia", ayuda: "Opcional, hasta 150 caracteres. Por ejemplo, la escuela o dirección que administra los programas." },
  { campo: "correo", etiqueta: "Correo de contacto", ayuda: "Opcional. Por ejemplo, contacto@posgrado.example.", tipo: "email", autoComplete: "off" },
  { campo: "telefono", etiqueta: "Teléfono de contacto", ayuda: "Opcional. De 7 a 20 caracteres: números, espacios, paréntesis, guiones y un «+» inicial. Por ejemplo, +593 2 000 0000.", tipo: "tel", autoComplete: "off" },
  { campo: "direccion", etiqueta: "Dirección", ayuda: "Opcional, hasta 300 caracteres.", autoComplete: "off" },
  { campo: "sitioWeb", etiqueta: "Sitio web", ayuda: "Opcional. Debe empezar por https://.", tipo: "url", autoComplete: "off" },
  { campo: "textoDocumentos", etiqueta: "Texto para documentos", ayuda: "Opcional, hasta 300 caracteres. Se imprime al pie de los documentos y reportes PDF que se generen desde ahora; los ya emitidos no cambian.", largo: true },
]

/** Título de la tarjeta (en la página): recibe el foco tras guardar. */
export const ID_TITULO_DATOS = "titulo-datos-institucion"

const idCampo = (c: CampoFormulario) => `institucion-${c}`

/**
 * Datos institucionales (§3.1, D-362). Reemplazo completo con la versión leída (D-375): si otro administrador guardó antes,
 * se avisa y se ofrece recargar. Las mismas reglas del backend se comprueban antes de enviar.
 */
export function FormularioDatosInstitucion({ configuracion }: { configuracion: ConfiguracionAdministracion }) {
  const router = useRouter()
  const [valores, setValores] = useState<DatosFormulario>(() => formularioDesde(configuracion))
  const [errores, setErrores] = useState<ErroresFormulario>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)
  const [obsoleta, setObsoleta] = useState(false)
  const [pendiente, iniciar] = useTransition()
  const resumen = useRef<HTMLDivElement>(null)

  const camposConError = CAMPOS.filter((d) => errores[d.campo])
  const hayResumen = camposConError.length > 0 || errorGeneral !== null

  function enfocarResumen() {
    // Espera a que el resumen exista en el DOM antes de enfocarlo.
    requestAnimationFrame(() => resumen.current?.focus())
  }

  function cambiar(campo: CampoFormulario, valor: string) {
    setValores((v) => ({ ...v, [campo]: valor }))
    if (errores[campo]) setErrores((e) => ({ ...e, [campo]: undefined }))
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErrorGeneral(null)
    const nuevos = validarFormulario(valores)
    setErrores(nuevos)
    if (Object.values(nuevos).some(Boolean)) {
      enfocarResumen()
      return
    }
    iniciar(async () => {
      const r = await guardarDatosAction(configuracion.version, valores)
      if (r.ok) {
        toast.success("Datos institucionales guardados.")
        router.refresh()
        // El formulario se vuelve a montar con los datos nuevos: el foco pasa al título de la tarjeta, que no se remonta.
        document.getElementById(ID_TITULO_DATOS)?.focus()
      } else if (esVersionObsoleta(r.error)) {
        setObsoleta(true)
      } else {
        setErrorGeneral(r.mensaje)
        enfocarResumen()
      }
    })
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-5" aria-label="Datos institucionales">
      {!configuracion.informacionConfirmada && (
        <Alert role="status">
          <Info />
          <AlertTitle>Información pendiente de confirmar</AlertTitle>
          <AlertDescription>Revisa los datos y guarda el formulario al menos una vez: es el primer paso de la configuración inicial.</AlertDescription>
        </Alert>
      )}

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
        <div ref={resumen} tabIndex={-1} role="alert" className="rounded-xl border border-destructive/50 p-3 text-sm text-destructive outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <p className="font-medium">{camposConError.length > 0 ? `Corrige ${camposConError.length === 1 ? "este campo" : "estos campos"} para guardar:` : "No se pudo guardar:"}</p>
          {camposConError.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {camposConError.map((d) => (
                <li key={d.campo}>
                  <a
                    href={`#${idCampo(d.campo)}`}
                    className="underline underline-offset-2"
                    onClick={(ev) => {
                      ev.preventDefault()
                      document.getElementById(idCampo(d.campo))?.focus()
                    }}
                  >
                    {d.etiqueta}
                  </a>
                  : {errores[d.campo]}
                </li>
              ))}
            </ul>
          ) : (
            <p>{errorGeneral}</p>
          )}
        </div>
      )}

      <FieldGroup className="grid items-start gap-x-6 gap-y-5 md:grid-cols-2">
        {CAMPOS.map((d) => {
          const id = idCampo(d.campo)
          const error = errores[d.campo]
          const descritoPor = error ? `${id}-ayuda ${id}-error` : `${id}-ayuda`
          return (
            <Field key={d.campo} data-invalid={error ? true : undefined} className={d.largo || d.campo === "nombre" ? "md:col-span-2" : undefined}>
              <FieldLabel htmlFor={id}>
                {d.etiqueta}
                {d.obligatorio && <span aria-hidden> *</span>}
              </FieldLabel>
              {d.largo ? (
                <Textarea id={id} name={d.campo} value={valores[d.campo]} rows={3} required={d.obligatorio} aria-invalid={error ? true : undefined} aria-describedby={descritoPor} onChange={(e) => cambiar(d.campo, e.target.value)} />
              ) : (
                <Input id={id} name={d.campo} type={d.tipo ?? "text"} autoComplete={d.autoComplete} value={valores[d.campo]} required={d.obligatorio} className="min-h-11" aria-invalid={error ? true : undefined} aria-describedby={descritoPor} onChange={(e) => cambiar(d.campo, e.target.value)} />
              )}
              <FieldDescription id={`${id}-ayuda`}>{d.ayuda}</FieldDescription>
              {error && (
                <p id={`${id}-error`} className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </Field>
          )
        })}
      </FieldGroup>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {configuracion.actualizadoPor
            ? `Última modificación el ${configuracion.actualizadoEn.texto} por ${configuracion.actualizadoPor}.`
            : `Última modificación el ${configuracion.actualizadoEn.texto}.`}{" "}
          Hora de Ecuador.
        </p>
        <Button type="submit" className="min-h-11" disabled={pendiente}>
          {pendiente ? "Guardando…" : "Guardar datos"}
        </Button>
      </div>
    </form>
  )
}
