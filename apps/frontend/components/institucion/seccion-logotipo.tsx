"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { AlertTriangle } from "lucide-react"
import { toast } from "sonner"
import { MarcaLogotipo } from "@/components/brand"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { logotipoSubidoAction, retirarLogotipoAction } from "@/lib/institucion/actions"
import { subirLogotipo } from "@/lib/institucion/subida-cliente"
import { esVersionObsoleta, LOGOTIPO_ACCEPT, LOGOTIPO_MAX_MB, MENSAJE_VERSION_OBSOLETA, validarArchivoLogotipo, type ConfiguracionAdministracion } from "@/lib/institucion/tipos"

/** Título de la tarjeta (en la página): recibe el foco tras guardar. */
export const ID_TITULO_LOGOTIPO = "titulo-logotipo"

/** Un marco de la vista previa (D-366): el logotipo elegido, en el tamaño en que aparecerá. */
function Marco({ titulo, nota, children, papel }: { titulo: string; nota: string; children: React.ReactNode; papel?: boolean }) {
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <div className={`flex min-h-16 items-center gap-3 overflow-hidden rounded-lg border p-3 ${papel ? "bg-white text-neutral-900" : "bg-muted/30"}`}>{children}</div>
      <figcaption className="text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{titulo}.</span> {nota}
      </figcaption>
    </figure>
  )
}

/**
 * Logotipo institucional (§3.2, D-364…D-367): vista previa en el navegador antes de guardar, subir o reemplazar, y retirar
 * con confirmación. El servidor revisa el archivo, lo ajusta a 512 px manteniendo proporciones y solo sirve el PNG resultante.
 */
export function SeccionLogotipo({ configuracion }: { configuracion: ConfiguracionAdministracion }) {
  const router = useRouter()
  const [archivo, setArchivo] = useState<File | null>(null)
  const [vista, setVista] = useState<string | null>(null)
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null)
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null)
  const [obsoleta, setObsoleta] = useState(false)
  const [retirar, setRetirar] = useState(false)
  const [subiendo, iniciarSubida] = useTransition()
  const [retirando, iniciarRetiro] = useTransition()
  const entrada = useRef<HTMLInputElement>(null)
  const botonRetirar = useRef<HTMLButtonElement>(null)
  const retiroExitoso = useRef(false)
  const { logotipo, nombre, unidad, version } = configuracion

  // La URL de la vista previa se libera al cambiar de archivo y al salir.
  useEffect(() => {
    if (!archivo) return
    const url = URL.createObjectURL(archivo)
    setVista(url)
    return () => URL.revokeObjectURL(url)
  }, [archivo])

  function limpiar() {
    setArchivo(null)
    setVista(null)
    setErrorArchivo(null)
    if (entrada.current) entrada.current.value = ""
  }

  function elegir(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null
    setErrorEnvio(null)
    if (!f) return limpiar()
    const problema = validarArchivoLogotipo(f)
    if (problema) {
      setArchivo(null)
      setVista(null)
      setErrorArchivo(problema)
      e.target.value = ""
      return
    }
    setErrorArchivo(null)
    setArchivo(f)
  }

  function guardar() {
    if (!archivo) return
    setErrorEnvio(null)
    iniciarSubida(async () => {
      const r = await subirLogotipo(archivo, version)
      if (r.ok) {
        await logotipoSubidoAction()
        toast.success("Logotipo guardado.")
        limpiar()
        router.refresh()
        // limpiar() desactiva el botón enfocado: el foco pasa al título de la tarjeta.
        document.getElementById(ID_TITULO_LOGOTIPO)?.focus()
      } else if (esVersionObsoleta(r.error)) setObsoleta(true)
      else setErrorEnvio(r.mensaje)
    })
  }

  function confirmarRetiro() {
    iniciarRetiro(async () => {
      const r = await retirarLogotipoAction(version)
      setRetirar(false)
      if (r.ok) {
        retiroExitoso.current = true
        toast.success("Logotipo retirado: se usa el icono predeterminado.")
        router.refresh()
      } else if (esVersionObsoleta(r.error)) setObsoleta(true)
      else setErrorEnvio(r.mensaje)
    })
  }

  const ayudaId = "logotipo-ayuda"
  const errorId = "logotipo-error"

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">Logotipo actual</h3>
        {logotipo ? (
          <div className="flex w-fit max-w-full items-center rounded-lg border bg-muted/30 p-3">
            <MarcaLogotipo marca={{ nombre, unidad, logotipo }} className="max-h-16 w-auto max-w-full" alt={`Logotipo actual de ${nombre}`} />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Todavía no hay logotipo: se muestra el icono predeterminado.</p>
        )}
      </div>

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

      <Field data-invalid={errorArchivo ? true : undefined}>
        <FieldLabel htmlFor="logotipo-archivo">{logotipo ? "Elegir un logotipo nuevo" : "Elegir un logotipo"}</FieldLabel>
        <Input
          ref={entrada}
          id="logotipo-archivo"
          type="file"
          accept={LOGOTIPO_ACCEPT}
          className="min-h-11 py-2"
          disabled={subiendo}
          aria-invalid={errorArchivo ? true : undefined}
          aria-describedby={errorArchivo ? `${ayudaId} ${errorId}` : ayudaId}
          onChange={elegir}
        />
        <FieldDescription id={ayudaId}>
          PNG, JPG, JPEG o SVG, de hasta {LOGOTIPO_MAX_MB} MB. El servidor lo ajusta a un máximo de 512 × 512 px manteniendo las proporciones y no lo agranda. Un SVG con scripts, enlaces externos o elementos no permitidos se rechaza.
        </FieldDescription>
        {errorArchivo && (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {errorArchivo}
          </p>
        )}
      </Field>

      {archivo && vista && (
        <section aria-labelledby="logotipo-vista-titulo" className="flex flex-col gap-3">
          <h3 id="logotipo-vista-titulo" className="text-sm font-medium">
            Vista previa de «{archivo.name}»
          </h3>
          <p className="text-xs text-muted-foreground">Así se vería en cada lugar. Todavía no se guardó: confirma con «{logotipo ? "Reemplazar logotipo" : "Guardar logotipo"}».</p>
          <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-3">
            <Marco titulo="Menú lateral" nota="Cuadro de 32 px.">
              {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local del archivo elegido */}
              <img src={vista} alt="Vista previa del logotipo en el menú lateral" className="size-8 shrink-0 object-contain" />
              <span className="min-w-0 truncate text-sm font-semibold">{nombre}</span>
            </Marco>
            <Marco titulo="Inicio de sesión y catálogo" nota="Cuadro de 36 px junto al nombre.">
              {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local del archivo elegido */}
              <img src={vista} alt="Vista previa del logotipo en la cabecera de acceso" className="size-9 shrink-0 object-contain" />
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate font-semibold">{nombre}</span>
                {unidad && <span className="truncate text-xs text-muted-foreground">{unidad}</span>}
              </span>
            </Marco>
            <Marco titulo="Documentos PDF" nota="Alto máximo de 48 pt sobre fondo blanco." papel>
              {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local del archivo elegido */}
              <img src={vista} alt="Vista previa del logotipo en la cabecera de los documentos" className="h-12 w-auto max-w-full shrink-0 object-contain" />
            </Marco>
          </div>
        </section>
      )}

      {errorEnvio && (
        <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
          {errorEnvio}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" className="min-h-11" disabled={!archivo || subiendo} onClick={guardar}>
          {subiendo ? "Guardando…" : logotipo ? "Reemplazar logotipo" : "Guardar logotipo"}
        </Button>
        {archivo && (
          <Button type="button" variant="outline" className="min-h-11" disabled={subiendo} onClick={limpiar}>
            Cancelar
          </Button>
        )}
        {logotipo && (
          <Button
            ref={botonRetirar}
            type="button"
            variant="outline"
            className="min-h-11 sm:ml-auto"
            disabled={subiendo || retirando}
            onClick={() => {
              retiroExitoso.current = false
              setRetirar(true)
            }}
          >
            Retirar logotipo
          </Button>
        )}
      </div>

      <AlertDialog open={retirar} onOpenChange={(o) => !o && !retirando && setRetirar(false)}>
        <AlertDialogContent finalFocus={() => (retiroExitoso.current ? entrada.current : botonRetirar.current)}>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Retirar el logotipo?</AlertDialogTitle>
            <AlertDialogDescription>
              Se volverá a mostrar el icono predeterminado en el menú, el inicio de sesión, el catálogo y los documentos nuevos. Los documentos ya emitidos no cambian y el archivo anterior se conserva.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={retirando}>Cancelar</AlertDialogCancel>
            <Button variant="destructive" disabled={retirando} onClick={confirmarRetiro}>
              {retirando ? "Retirando…" : "Retirar logotipo"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
