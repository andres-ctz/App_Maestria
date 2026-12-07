"use client"

import { LOCALE } from "@/lib/config/region"
import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { FileUp, Loader2, X } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ErrorForm } from "@/components/cursos/curso-detalle"
import { enviarIntento } from "@/lib/actividades/subida-cliente"
import {
  ACCEPT_ENTREGA,
  MAX_ARCHIVOS_INTENTO,
  MAX_COMENTARIO,
  TEXTO_FORMATOS,
  tamanoLegible,
  textoRestantes,
  validarArchivosEntrega,
  type ActividadEstudianteApi,
  type IntentoApi,
} from "@/lib/actividades/tipos"
import { TAMANO_MAXIMO_MB } from "@/lib/postulaciones/tipos"

const clave = (f: File) => `${f.name}|${f.size}|${f.lastModified}`

/**
 * Envío de un intento (D-136, D-137, D-150): de 1 a 5 archivos y un comentario en UNA petición. `intentosVistos` es el número
 * de intentos usados que el estudiante veía al abrir el diálogo: si otro integrante entregó entre tanto, el servidor lo rechaza (D-144).
 */
export function DialogoEntregaIntento({ actividad, onCerrar, onOcupado, onEnviado }: { actividad: ActividadEstudianteApi; onCerrar: (huboCambio?: boolean) => void; onOcupado: (ocupado: boolean) => void; onEnviado: (i: IntentoApi) => void }) {
  const router = useRouter()
  const entrada = useRef<HTMLInputElement>(null)
  const [archivos, setArchivos] = useState<File[]>([])
  const [comentario, setComentario] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  // Los intentos que veía al abrir el diálogo (D-144): no cambian mientras el diálogo está abierto.
  const [intentosVistos] = useState(actividad.intentosUsados)
  const problema = archivos.length > 0 ? validarArchivosEntrega(archivos) : null
  const grupal = actividad.modalidad === "grupal"

  function agregar(lista: FileList | null) {
    if (!lista) return
    // Se copia ANTES de vaciar el campo: `FileList` es una vista viva y quedaría vacía cuando React ejecute la actualización.
    const nuevos = Array.from(lista)
    setError(null)
    setArchivos((previos) => {
      const vistos = new Set(previos.map(clave))
      return [...previos, ...nuevos.filter((f) => !vistos.has(clave(f)))]
    })
    // Así se puede volver a elegir el mismo archivo después de quitarlo.
    if (entrada.current) entrada.current.value = ""
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    const p = validarArchivosEntrega(archivos)
    if (p) return setError(p)
    setError(null)
    onOcupado(true)
    empezar(async () => {
      const r = await enviarIntento(actividad.id, { archivos, comentario, intentosVistos })
      onOcupado(false)
      if (!r.ok) {
        toast.error("No se envió el intento", { description: r.mensaje })
        // Los intentos cambiaron (otro integrante entregó): se cierra y se recarga para que vea «Tus intentos» al día.
        if (r.error === "intentos-cambiaron") {
          onCerrar(true)
          router.refresh()
          return
        }
        setError(r.mensaje)
        return
      }
      toast.success(`Intento ${r.datos.intento.numero} enviado`)
      onEnviado(r.datos.intento)
      onCerrar(true)
      router.refresh()
    })
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={enviar} noValidate aria-busy={pendiente}>
      <DialogHeader>
        <DialogTitle>{intentosVistos === 0 ? "Entregar la actividad" : "Enviar otro intento"}</DialogTitle>
        <DialogDescription>
          Este será el intento {intentosVistos + 1} de {actividad.intentosMaximos}. Un intento enviado no se puede editar ni borrar.
          {grupal && " La entrega es del grupo: cualquier integrante puede enviar y los intentos se cuentan por grupo."}
        </DialogDescription>
      </DialogHeader>

      <Field>
        <FieldLabel htmlFor="intento-archivos">Archivos (de 1 a {MAX_ARCHIVOS_INTENTO})</FieldLabel>
        <Input id="intento-archivos" ref={entrada} type="file" multiple accept={ACCEPT_ENTREGA} disabled={pendiente} aria-invalid={problema ? true : undefined} aria-describedby={problema ? "intento-archivos-ayuda intento-archivos-error" : "intento-archivos-ayuda"} onChange={(e) => agregar(e.target.files)} />
        <FieldDescription id="intento-archivos-ayuda">
          {TEXTO_FORMATOS}. Hasta {TAMANO_MAXIMO_MB} MB cada uno. No se admiten archivos comprimidos (ZIP). Se analizan antes de guardarse.
        </FieldDescription>
      </Field>

      <div aria-live="polite" className="flex flex-col gap-2">
        {archivos.length === 0 ? (
          <p className="text-xs text-muted-foreground">Aún no elegiste ningún archivo.</p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {archivos.length} {archivos.length === 1 ? "archivo elegido" : "archivos elegidos"}.
            </p>
            <ul aria-label="Archivos elegidos" className="flex flex-col divide-y rounded-md border">
              {archivos.map((f) => (
                <li key={clave(f)} className="flex min-w-0 items-center justify-between gap-2 p-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm break-all">{f.name}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{tamanoLegible(f.size)}</span>
                  </span>
                  <Button type="button" size="icon-sm" variant="ghost" disabled={pendiente} aria-label={`Quitar ${f.name}`} onClick={() => setArchivos((a) => a.filter((x) => clave(x) !== clave(f)))}>
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
        {problema && (
          <p id="intento-archivos-error" className="text-xs text-destructive">
            {problema}
          </p>
        )}
      </div>

      <Field>
        <FieldLabel htmlFor="intento-comentario">Comentario (opcional)</FieldLabel>
        <Textarea id="intento-comentario" value={comentario} maxLength={MAX_COMENTARIO} disabled={pendiente} onChange={(e) => setComentario(e.target.value)} />
        <FieldDescription>Hasta {MAX_COMENTARIO.toLocaleString(LOCALE)} caracteres. Texto plano.</FieldDescription>
      </Field>

      <div role="status" aria-live="polite">
        {pendiente && (
          <Alert role="none">
            <Loader2 className="animate-spin" />
            <AlertDescription>Enviando y analizando los archivos. No cierres esta página.</AlertDescription>
          </Alert>
        )}
      </div>
      <ErrorForm mensaje={error} />

      <DialogFooter>
        <Button type="button" variant="ghost" disabled={pendiente} onClick={() => onCerrar(false)}>
          Volver
        </Button>
        <Button type="submit" disabled={pendiente || archivos.length === 0 || Boolean(problema)}>
          {pendiente ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <FileUp data-icon="inline-start" />}
          Enviar intento
        </Button>
      </DialogFooter>
      <p className="text-xs text-muted-foreground">{textoRestantes(actividad.intentosMaximos - intentosVistos - 1)} después de este.</p>
    </form>
  )
}
