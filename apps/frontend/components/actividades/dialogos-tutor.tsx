"use client"

import { ETIQUETA_ZONA } from "@/lib/config/region"
import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ErrorForm, Pie } from "@/components/cursos/curso-detalle"
import { CampoMotivo } from "@/components/cursos/tutores-curso"
import { CorreoEnlace, ListaPersonas } from "@/components/actividades/comunes"
import { CalificacionEntrega } from "@/components/actividades/calificacion-entrega"
import { IntentosLista } from "@/components/actividades/intentos"
import { cambiarEstadoActividadAction, cargarEntregaAction, publicarCalificacionesAction, quitarAdjuntoAction, registrarSinEntregaAction, type ResultadoAccion } from "@/lib/actividades/actions"
import { subirAdjunto } from "@/lib/actividades/subida-cliente"
import { ACCEPT_ENTREGA, MAX_ADJUNTOS, TEXTO_FORMATOS, motivoValido, problemaDeArchivo, tamanoLegible, type AccionActividad, type ActividadTutorApi, type AdjuntoApi, type DetalleEntregaApi, type SujetoEntregaApi } from "@/lib/actividades/tipos"
import { TAMANO_MAXIMO_MB } from "@/lib/postulaciones/tipos"

type Cerrar = (huboCambio?: boolean) => void
const ERROR_RED = "No se pudo conectar con el servidor. Inténtalo de nuevo."

/** Ejecuta una acción de servidor dentro del diálogo: error visible en el propio diálogo y, al terminar, cierra y refresca. */
function useAccion(onCerrar: Cerrar, despues?: (router: ReturnType<typeof useRouter>) => void) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  function ejecutar(accion: () => Promise<ResultadoAccion>, exito: string) {
    setError(null)
    empezar(async () => {
      let r: ResultadoAccion
      try {
        r = await accion()
      } catch {
        r = { ok: false, mensaje: ERROR_RED }
      }
      if (r.ok) {
        toast.success(exito)
        onCerrar(true)
        if (despues) despues(router)
        else router.refresh()
      } else {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
      }
    })
  }
  return { error, pendiente, ejecutar }
}

// ------------------------------------------------------------------ publicar, retirar la publicación y borrar
export function DialogoEstadoActividad({ accion, actividad, onCerrar }: { accion: AccionActividad; actividad: ActividadTutorApi; onCerrar: Cerrar }) {
  const [motivo, setMotivo] = useState("")
  const volver = `/tutor/actividades/${encodeURIComponent(actividad.asignatura.id)}`
  const { error, pendiente, ejecutar } = useAccion(onCerrar, accion === "borrar" ? (router) => router.push(volver) : undefined)
  const invalido = accion === "retirar" && !motivoValido(motivo)
  const textos = {
    publicar: {
      titulo: "Publicar la actividad",
      texto: `«${actividad.titulo}» se verá a los estudiantes desde el ${actividad.fechaPublicacion.texto} (${ETIQUETA_ZONA}) y vencerá el ${actividad.fechaVencimiento.texto}. Desde que se publica, cada cambio exige motivo y queda en el historial. Cuando sea visible, las fechas ya no se editan; el título, la descripción, las instrucciones y los adjuntos sí, y la modalidad, el conjunto de grupos y bajar los intentos solo mientras no haya entregas. Si la fecha de publicación ya pasó, queda abierta enseguida.`,
      boton: "Publicar",
      exito: "Actividad publicada",
    },
    retirar: {
      titulo: "Retirar la publicación",
      texto: `«${actividad.titulo}» vuelve a ser un borrador y los estudiantes no la verán. Solo se puede mientras todavía no sea visible. Queda registrado con tu motivo.`,
      boton: "Retirar publicación",
      exito: "Publicación retirada",
    },
    borrar: {
      titulo: "Borrar el borrador",
      texto: `Se borrará «${actividad.titulo}» con sus adjuntos. Solo se puede con un borrador que nunca se publicó: lo publicado alguna vez se conserva.`,
      boton: "Borrar borrador",
      exito: "Borrador borrado",
    },
  }[accion]
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) ejecutar(() => cambiarEstadoActividadAction(actividad.id, accion, accion === "retirar" ? motivo : undefined), textos.exito)
      }}
    >
      <DialogHeader>
        <DialogTitle>{textos.titulo}</DialogTitle>
        <DialogDescription>{textos.texto}</DialogDescription>
      </DialogHeader>
      {accion === "retirar" && <CampoMotivo id="retirar" valor={motivo} setValor={setMotivo} obligatorio />}
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta={textos.boton} destructivo={accion === "borrar"} onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ adjuntos
export function DialogoAgregarAdjunto({ actividad, onCerrar, onOcupado }: { actividad: ActividadTutorApi; onCerrar: Cerrar; onOcupado: (ocupado: boolean) => void }) {
  const router = useRouter()
  const entrada = useRef<HTMLInputElement>(null)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const exigirMotivo = actividad.permisos.motivoObligatorio
  const invalidoMotivo = exigirMotivo ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)

  function elegir(f: File | undefined) {
    setError(f ? problemaDeArchivo(f) : null)
    setArchivo(f ?? null)
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (!archivo || invalidoMotivo) return setError(!archivo ? "Elige un archivo." : "Escribe el motivo (de 3 a 500 caracteres).")
    const problema = problemaDeArchivo(archivo)
    if (problema) return setError(problema)
    setError(null)
    onOcupado(true)
    empezar(async () => {
      const r = await subirAdjunto(actividad.id, { archivo, motivo })
      onOcupado(false)
      if (!r.ok) {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
        return
      }
      toast.success("Adjunto agregado")
      onCerrar(true)
      router.refresh()
    })
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={enviar} noValidate>
      <DialogHeader>
        <DialogTitle>Agregar un adjunto</DialogTitle>
        <DialogDescription>
          Un archivo por vez ({TEXTO_FORMATOS}; hasta {TAMANO_MAXIMO_MB} MB). La actividad admite hasta {MAX_ADJUNTOS} adjuntos. Se analiza antes de guardarse.
        </DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="adjunto-archivo">Archivo</FieldLabel>
        <Input id="adjunto-archivo" ref={entrada} type="file" accept={ACCEPT_ENTREGA} disabled={pendiente} aria-describedby="adjunto-archivo-ayuda" onChange={(e) => elegir(e.target.files?.[0])} />
        <FieldDescription id="adjunto-archivo-ayuda">{archivo ? `Elegido: ${archivo.name} (${tamanoLegible(archivo.size)}).` : "Aún no elegiste ningún archivo."}</FieldDescription>
      </Field>
      {(exigirMotivo || motivo) && <CampoMotivo id="adjunto" valor={motivo} setValor={setMotivo} obligatorio={exigirMotivo} />}
      <div role="status" aria-live="polite" className="text-xs text-muted-foreground">
        {pendiente && "Subiendo y analizando el archivo…"}
      </div>
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={!archivo} etiqueta="Agregar adjunto" onVolver={() => !pendiente && onCerrar(false)} />
    </form>
  )
}

export function DialogoQuitarAdjunto({ actividad, adjunto, onCerrar }: { actividad: ActividadTutorApi; adjunto: AdjuntoApi; onCerrar: Cerrar }) {
  const [motivo, setMotivo] = useState("")
  const { error, pendiente, ejecutar } = useAccion(onCerrar)
  const exigir = actividad.permisos.motivoObligatorio
  const invalido = exigir ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) ejecutar(() => quitarAdjuntoAction(actividad.id, adjunto.archivoId, motivo, exigir), "Adjunto retirado")
      }}
    >
      <DialogHeader>
        <DialogTitle>Quitar el adjunto</DialogTitle>
        <DialogDescription>
          «{adjunto.nombre}» dejará de verse para los estudiantes. No se borra: queda en el historial y tú puedes seguir viéndolo entre los adjuntos retirados.
        </DialogDescription>
      </DialogHeader>
      {(exigir || motivo) && <CampoMotivo id="quitar-adjunto" valor={motivo} setValor={setMotivo} obligatorio={exigir} />}
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta="Quitar adjunto" destructivo onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ calificaciones (fase B)
/** D-161: publicar las calificaciones de la actividad. No se retira: después, cada cambio exige motivo. */
export function DialogoPublicarCalificaciones({ actividadId, calificadas, pendientesDeCalificar, onCerrar }: { actividadId: string; calificadas: number; pendientesDeCalificar: number; onCerrar: Cerrar }) {
  const { error, pendiente, ejecutar } = useAccion(onCerrar)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        ejecutar(() => publicarCalificacionesAction(actividadId), "Calificaciones publicadas")
      }}
    >
      <DialogHeader>
        <DialogTitle>Publicar las calificaciones</DialogTitle>
        <DialogDescription>
          Los estudiantes verán su nota y la retroalimentación de {calificadas === 1 ? "la entrega calificada" : `las ${calificadas} entregas calificadas`}. La publicación no se retira: después, cambiar una nota exige motivo y queda en el historial.
          {pendientesDeCalificar > 0 ? ` Quedan ${pendientesDeCalificar === 1 ? "1 entrega" : `${pendientesDeCalificar} entregas`} sin calificar: sus notas se verán en cuanto las guardes.` : ""}
        </DialogDescription>
      </DialogHeader>
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} etiqueta="Publicar calificaciones" onVolver={() => onCerrar(false)} />
    </form>
  )
}

/** D-162: «Sin entrega» (nota 0) para un sujeto o para todos los que faltan. Solo tras el vencimiento. */
export function DialogoSinEntrega({ actividadId, sujeto, faltan, onCerrar }: { actividadId: string; sujeto: SujetoEntregaApi | null; faltan: number; onCerrar: Cerrar }) {
  const { error, pendiente, ejecutar } = useAccion(onCerrar)
  const destino = sujeto ? (sujeto.tipo === "grupo" && sujeto.grupoId ? { grupoId: sujeto.grupoId } : sujeto.matriculaId ? { matriculaId: sujeto.matriculaId } : null) : ({ todos: true } as const)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!destino) return
        ejecutar(async () => {
          const r = await registrarSinEntregaAction(actividadId, destino)
          if (!r.ok) return r
          if (!sujeto && r.registradas === 0) return { ok: false, mensaje: "No quedaba nadie a quien registrar: quienes faltan ya tienen calificación." }
          return { ok: true }
        }, sujeto ? "Registrado «Sin entrega»" : "Registrado «Sin entrega» a quienes faltaban")
      }}
    >
      <DialogHeader>
        <DialogTitle>Registrar «Sin entrega»</DialogTitle>
        <DialogDescription>
          {sujeto
            ? `${sujeto.nombre} recibirá un 0 «Sin entrega» en esta actividad.`
            : `Quienes faltan por entregar y aún no tienen calificación (${faltan}) recibirán un 0 «Sin entrega».`}{" "}
          {sujeto?.tipo === "grupo" || (!sujeto && faltan > 0) ? "En los grupos, la nota se aplica a sus integrantes actuales. " : ""}
          Queda en el historial; la verán cuando las calificaciones estén publicadas.
        </DialogDescription>
      </DialogHeader>
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={!destino} etiqueta="Registrar «Sin entrega»" destructivo onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ detalle de una entrega
type Estado = { fase: "cargando" } | { fase: "error"; mensaje: string } | { fase: "listo"; entrega: DetalleEntregaApi["entrega"] }

/**
 * Entrega de una persona o de un grupo con todos sus intentos y su calificación (fase B). Se pide al abrir (el backend filtra por
 * alcance). Las escrituras de la calificación devuelven la entrega actualizada y refrescan la lista de detrás.
 */
export function DialogoEntrega({ sujeto, onCerrar }: { sujeto: SujetoEntregaApi; onCerrar: Cerrar }) {
  const router = useRouter()
  const [estado, setEstado] = useState<Estado>({ fase: "cargando" })

  useEffect(() => {
    let vigente = true
    if (!sujeto.entregaId) return
    cargarEntregaAction(sujeto.entregaId)
      .then((r) => vigente && setEstado(r.ok ? { fase: "listo", entrega: r.entrega } : { fase: "error", mensaje: r.mensaje }))
      .catch(() => vigente && setEstado({ fase: "error", mensaje: ERROR_RED }))
    return () => {
      vigente = false
    }
  }, [sujeto.entregaId])
  const e = estado.fase === "listo" ? estado.entrega : null
  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="break-words">Entrega de {sujeto.nombre}</DialogTitle>
        <DialogDescription>
          {sujeto.tipo === "grupo" ? "Entrega del grupo: cada intento muestra quién lo cargó y los integrantes del grupo al enviarlo." : "Intentos enviados, con sus archivos."}
        </DialogDescription>
      </DialogHeader>
      {sujeto.correo && <CorreoEnlace correo={sujeto.correo} />}
      {sujeto.tipo === "grupo" && sujeto.integrantes.length > 0 && <ListaPersonas personas={sujeto.integrantes} etiqueta="Integrantes actuales del grupo" />}
      <div role="status" aria-live="polite">
        {estado.fase === "cargando" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Cargando la entrega…
          </p>
        )}
      </div>
      {estado.fase === "error" && <ErrorForm mensaje={estado.mensaje} />}
      {e && (
        <CalificacionEntrega
          entrega={e}
          onActualizada={(nueva) => {
            setEstado({ fase: "listo", entrega: nueva })
            // La lista de detrás (notas, totales) se actualiza sin cerrar el diálogo: el estado del cliente se conserva.
            router.refresh()
          }}
        />
      )}
      {e && (
        <section aria-label="Intentos" className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Intentos</h3>
          <IntentosLista intentos={e.intentos} modalidad={e.actividad.modalidad} nivel={4} />
        </section>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onCerrar(false)}>
          Cerrar
        </Button>
      </DialogFooter>
    </div>
  )
}
