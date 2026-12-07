"use client"

import { LOCALE } from "@/lib/config/region"
import { useRef, useState, useTransition } from "react"
import { History, Loader2, Paperclip, Pencil, Scale, Trash2, UserCog } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ToneBadge } from "@/components/status/status-badge"
import { ErrorForm } from "@/components/cursos/curso-detalle"
import { CampoMotivo } from "@/components/cursos/tutores-curso"
import { CampoSelect, ListaArchivos, TextoLargo } from "@/components/actividades/comunes"
import { ajustarAction, calificarAction, penalizarAction, quitarArchivoRetroalimentacionAction, type ResultadoEntrega } from "@/lib/actividades/actions"
import { subirArchivoRetroalimentacion } from "@/lib/actividades/subida-cliente"
import {
  ACCEPT_ENTREGA,
  MAX_ARCHIVOS_RETROALIMENTACION,
  MAX_RETROALIMENTACION,
  TEXTO_FORMATOS,
  aCalificacionDetalle,
  aprueba,
  leerNota,
  motivoValido,
  nombrePersona,
  notaLegible,
  problemaDeArchivo,
  tamanoLegible,
  urlDescargaRetroalimentacion,
  type CalificacionDetalleApi,
  type DetalleEntregaApi,
  type IntegranteCalificacionApi,
} from "@/lib/actividades/tipos"
import { TAMANO_MAXIMO_MB } from "@/lib/postulaciones/tipos"

type Entrega = DetalleEntregaApi["entrega"]
const ERROR_RED = "No se pudo conectar con el servidor. Inténtalo de nuevo."
const claseResumen = "flex cursor-pointer items-center gap-2 rounded-sm text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"

/** Ejecuta una acción que devuelve la entrega actualizada: la pasa a `onActualizada` y deja el error en el propio formulario. */
function useEscritura(onActualizada: (e: Entrega) => void) {
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  function ejecutar(accion: () => Promise<ResultadoEntrega>, exito: string, despues?: () => void) {
    setError(null)
    empezar(async () => {
      let r: ResultadoEntrega
      try {
        r = await accion()
      } catch {
        r = { ok: false, mensaje: ERROR_RED }
      }
      if (!r.ok) {
        setError(r.mensaje)
        return
      }
      toast.success(exito)
      onActualizada(r.entrega)
      despues?.()
    })
  }
  return { error, pendiente, ejecutar }
}

/**
 * Calificación de una entrega (§10.6–§10.8). El tutor con permiso califica, penaliza, ajusta y sube retroalimentación; el resto
 * (administración o curso en solo consulta) la ve sin botones. Los motivos que exige el backend se piden aquí también.
 */
export function CalificacionEntrega({ entrega, onActualizada }: { entrega: Entrega; onActualizada: (e: Entrega) => void }) {
  const c = entrega.calificacion
  const permisos = entrega.calificaciones
  const puede = permisos.puedeCalificar
  const publicadas = !!permisos.publicadasEn
  const [editando, setEditando] = useState(false)
  const grupal = entrega.actividad.modalidad === "grupal"

  return (
    <section aria-labelledby={`calif-${entrega.id}`} className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`calif-${entrega.id}`} className="text-sm font-medium">
          Calificación
        </h3>
        <ToneBadge tone={publicadas ? "success" : "neutral"}>{publicadas ? `Publicadas el ${permisos.publicadasEn!.texto}` : "Sin publicar"}</ToneBadge>
      </div>
      {permisos.avisoSoloLectura && <p className="text-xs text-muted-foreground">{permisos.avisoSoloLectura}</p>}

      {c && !editando && <ResumenCalificacion c={c} grupal={grupal} />}
      {!c && !puede && <p className="text-sm text-muted-foreground">Todavía sin calificar.</p>}

      {puede && entrega.intentos.length > 0 && (editando || !c) && (
        <FormularioCalificacion
          entrega={entrega}
          publicadas={publicadas}
          onListo={(e) => {
            onActualizada(e)
            setEditando(false)
          }}
          onCancelar={c ? () => setEditando(false) : undefined}
        />
      )}
      {puede && c && !editando && entrega.intentos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditando(true)}>
            <Pencil data-icon="inline-start" />
            {c.sinEntrega ? "Calificar el intento" : "Modificar la calificación"}
          </Button>
        </div>
      )}

      {puede && c && !c.sinEntrega && !editando && <Penalizacion entregaId={entrega.id} c={c} onActualizada={onActualizada} />}
      {c && grupal && c.integrantes.length > 0 && <Integrantes entregaId={entrega.id} c={c} puede={puede && !editando} onActualizada={onActualizada} />}
      {c && <ArchivosRetroalimentacion entregaId={entrega.id} c={c} puede={puede} publicadas={publicadas} onActualizada={onActualizada} onCalificacion={(nueva) => onActualizada({ ...entrega, calificacion: nueva })} />}
      {c && c.historial.length > 0 && <HistorialCalificacion c={c} />}
    </section>
  )
}

function ResumenCalificacion({ c, grupal }: { c: CalificacionDetalleApi; grupal: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-2xl font-semibold tabular-nums">{notaLegible(c.nota)}</span>
        <span className="text-xs text-muted-foreground">de 100</span>
        <ToneBadge tone={aprueba(c.nota) ? "success" : "warning"}>{aprueba(c.nota) ? "Alcanza la mínima" : "Por debajo de 70"}</ToneBadge>
        {c.sinEntrega && <ToneBadge tone="neutral">Sin entrega</ToneBadge>}
      </div>
      <p className="text-xs break-words text-muted-foreground tabular-nums">
        {c.sinEntrega ? "Registrada «Sin entrega»." : `Intento que cuenta: ${c.intentoNumero ?? "—"}.`}
        {c.penalizacion > 0 && ` Nota original ${notaLegible(c.notaOriginal)}, penalización −${notaLegible(c.penalizacion)}.`}
        {grupal && c.ajustes > 0 && ` ${c.ajustes === 1 ? "1 ajuste individual" : `${c.ajustes} ajustes individuales`}.`} Última modificación: {c.actualizadaEn.texto}, por {nombrePersona(c.calificadoPor)}.
      </p>
      {c.motivoPenalizacion && (
        <p className="text-xs break-words">
          <span className="text-muted-foreground">Motivo de la penalización: </span>
          {c.motivoPenalizacion}
        </p>
      )}
      {c.hayIntentoPosterior && (
        <Alert role="note">
          <AlertDescription>Llegó un intento posterior al que cuenta. Revísalo y, si corresponde, cambia el intento que cuenta.</AlertDescription>
        </Alert>
      )}
      {c.retroalimentacion && (
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-muted-foreground">Retroalimentación</span>
          <TextoLargo>{c.retroalimentacion}</TextoLargo>
        </div>
      )}
    </div>
  )
}

function FormularioCalificacion({ entrega, publicadas, onListo, onCancelar }: { entrega: Entrega; publicadas: boolean; onListo: (e: Entrega) => void; onCancelar?: () => void }) {
  const c = entrega.calificacion
  const ultimo = entrega.intentos[entrega.intentos.length - 1]!
  // D-164: preseleccionado el que ya cuenta o, si no hay, el último; el tutor lo confirma al guardar.
  const [intentoId, setIntentoId] = useState(c?.intentoId ?? ultimo.id)
  const [nota, setNota] = useState(c && !c.sinEntrega ? String(c.notaOriginal).replace(".", ",") : "")
  const [retro, setRetro] = useState(c?.retroalimentacion ?? "")
  const [motivo, setMotivo] = useState("")
  const { error, pendiente, ejecutar } = useEscritura(onListo)
  const valor = leerNota(nota)
  const cambiaIntento = !!c && !c.sinEntrega && c.intentoId !== intentoId
  const exigirMotivo = !!c && (publicadas || cambiaIntento || c.sinEntrega)
  const motivoMal = exigirMotivo ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)
  const id = `calificar-${entrega.id}`

  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (valor === null || motivoMal) return
        ejecutar(() => calificarAction(entrega.id, { intentoId, nota: valor, retroalimentacion: retro, motivo }), c ? "Calificación actualizada" : "Entrega calificada")
      }}
    >
      <CampoSelect
        id={`${id}-intento`}
        etiqueta="Intento que cuenta"
        items={[...entrega.intentos].reverse().map((i) => ({ value: i.id, label: `Intento ${i.numero} · ${i.enviadoEn.texto}${i.id === ultimo.id ? " (el último)" : ""}` }))}
        valor={intentoId}
        setValor={setIntentoId}
        placeholder="Elige el intento"
        disabled={pendiente}
      />
      <Field>
        <FieldLabel htmlFor={`${id}-nota`}>Nota (0 a 100)</FieldLabel>
        <Input
          id={`${id}-nota`}
          inputMode="decimal"
          autoComplete="off"
          value={nota}
          disabled={pendiente}
          aria-invalid={nota !== "" && valor === null}
          aria-describedby={`${id}-nota-ayuda`}
          className="max-w-32 tabular-nums"
          onChange={(e) => setNota(e.target.value)}
        />
        <FieldDescription id={`${id}-nota-ayuda`}>
          {nota !== "" && valor === null ? "Escribe un número de 0 a 100, con hasta 2 decimales (por ejemplo, 85,5)." : "Hasta 2 decimales. La nota mínima de aprobación es 70."}
          {c && c.penalizacion > 0 ? ` Se le restará la penalización de ${notaLegible(c.penalizacion)} puntos.` : ""}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-retro`}>Retroalimentación (opcional)</FieldLabel>
        <Textarea id={`${id}-retro`} value={retro} maxLength={MAX_RETROALIMENTACION} disabled={pendiente} rows={4} aria-describedby={`${id}-retro-ayuda`} onChange={(e) => setRetro(e.target.value)} />
        <FieldDescription id={`${id}-retro-ayuda`}>
          Hasta {MAX_RETROALIMENTACION.toLocaleString(LOCALE)} caracteres. {publicadas ? "Las calificaciones ya están publicadas: el estudiante la verá al guardar." : "El estudiante la verá cuando publiques las calificaciones."}
        </FieldDescription>
      </Field>
      {(exigirMotivo || motivo) && <CampoMotivo id={id} valor={motivo} setValor={setMotivo} obligatorio={exigirMotivo} />}
      {cambiaIntento && <p className="text-xs text-muted-foreground">Cambiar el intento que cuenta exige motivo y queda en el historial.</p>}
      <ErrorForm mensaje={error} />
      <div className="flex flex-wrap justify-end gap-2">
        {onCancelar && (
          <Button type="button" variant="ghost" disabled={pendiente} onClick={onCancelar}>
            Cancelar
          </Button>
        )}
        <Button type="submit" disabled={pendiente || valor === null || motivoMal}>
          {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
          {c ? "Guardar cambios" : "Guardar calificación"}
        </Button>
      </div>
    </form>
  )
}

function Penalizacion({ entregaId, c, onActualizada }: { entregaId: string; c: CalificacionDetalleApi; onActualizada: (e: Entrega) => void }) {
  const [abierto, setAbierto] = useState(false)
  const [puntos, setPuntos] = useState(c.penalizacion > 0 ? String(c.penalizacion).replace(".", ",") : "")
  const [motivo, setMotivo] = useState("")
  const { error, pendiente, ejecutar } = useEscritura(onActualizada)
  const valor = leerNota(puntos)
  const id = `penalizar-${entregaId}`
  if (!abierto) {
    return (
      <div>
        <Button size="sm" variant="outline" onClick={() => setAbierto(true)}>
          <Scale data-icon="inline-start" />
          {c.penalizacion > 0 ? "Cambiar la penalización" : "Aplicar una penalización"}
        </Button>
      </div>
    )
  }
  return (
    <form
      noValidate
      className="flex flex-col gap-3 rounded-md border p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (valor === null || !motivoValido(motivo)) return
        ejecutar(() => penalizarAction(entregaId, valor, motivo), valor === 0 ? "Penalización retirada" : "Penalización aplicada", () => setAbierto(false))
      }}
    >
      <p className="text-xs text-muted-foreground">
        La penalización no es automática (§10.6): resta puntos a la nota original ({notaLegible(c.notaOriginal)}) y la nota nunca baja de 0. Escribe 0 para quitarla.
      </p>
      <Field>
        <FieldLabel htmlFor={`${id}-puntos`}>Puntos a restar</FieldLabel>
        <Input id={`${id}-puntos`} inputMode="decimal" autoComplete="off" value={puntos} disabled={pendiente} aria-invalid={puntos !== "" && valor === null} className="max-w-32 tabular-nums" onChange={(e) => setPuntos(e.target.value)} />
      </Field>
      <CampoMotivo id={id} valor={motivo} setValor={setMotivo} obligatorio />
      <ErrorForm mensaje={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" disabled={pendiente} onClick={() => setAbierto(false)}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pendiente || valor === null || !motivoValido(motivo)}>
          {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
          Guardar penalización
        </Button>
      </div>
    </form>
  )
}

function Integrantes({ entregaId, c, puede, onActualizada }: { entregaId: string; c: CalificacionDetalleApi; puede: boolean; onActualizada: (e: Entrega) => void }) {
  const [ajustando, setAjustando] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{c.sinEntrega ? "Integrantes del grupo al registrar «Sin entrega»" : "Integrantes de la fotografía del intento que cuenta"}</span>
      <ul aria-label="Notas de los integrantes" className="flex flex-col divide-y rounded-md border">
        {c.integrantes.map((x) => (
          <li key={x.matriculaId} className="flex min-w-0 flex-col gap-1 p-2">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <span className="text-sm break-words">
                {nombrePersona(x)}
                {x.retirado && <span className="text-xs text-muted-foreground"> (matrícula retirada)</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className="text-sm font-medium tabular-nums">{notaLegible(x.nota)}</span>
                {x.notaAjustada !== null && <ToneBadge tone="info">Ajustada</ToneBadge>}
                {puede && ajustando !== x.matriculaId && (
                  <Button size="sm" variant="ghost" aria-label={`Ajustar la nota de ${nombrePersona(x)}`} onClick={() => setAjustando(x.matriculaId)}>
                    <UserCog data-icon="inline-start" />
                    Ajustar
                  </Button>
                )}
              </span>
            </div>
            {x.justificacion && (
              <p className="text-xs break-words">
                <span className="text-muted-foreground">Justificación: </span>
                {x.justificacion}
              </p>
            )}
            {ajustando === x.matriculaId && <FormularioAjuste entregaId={entregaId} integrante={x} onActualizada={onActualizada} onCerrar={() => setAjustando(null)} />}
          </li>
        ))}
      </ul>
    </div>
  )
}

function FormularioAjuste({ entregaId, integrante, onActualizada, onCerrar }: { entregaId: string; integrante: IntegranteCalificacionApi; onActualizada: (e: Entrega) => void; onCerrar: () => void }) {
  const [nota, setNota] = useState(integrante.notaAjustada !== null ? String(integrante.notaAjustada).replace(".", ",") : "")
  const [justificacion, setJustificacion] = useState("")
  const { error, pendiente, ejecutar } = useEscritura(onActualizada)
  const valor = leerNota(nota)
  const quitar = nota.trim() === "" && integrante.notaAjustada !== null
  const id = `ajuste-${entregaId}-${integrante.matriculaId}`
  const invalido = (!quitar && valor === null) || !motivoValido(justificacion)
  return (
    <form
      noValidate
      className="flex flex-col gap-2 rounded-md bg-muted/40 p-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (invalido) return
        ejecutar(() => ajustarAction(entregaId, integrante.matriculaId, quitar ? null : valor, justificacion), quitar ? "Ajuste retirado" : "Nota ajustada", onCerrar)
      }}
    >
      <Field>
        <FieldLabel htmlFor={`${id}-nota`}>Nota individual de {nombrePersona(integrante)}</FieldLabel>
        <Input id={`${id}-nota`} inputMode="decimal" autoComplete="off" value={nota} disabled={pendiente} aria-describedby={`${id}-ayuda`} className="max-w-32 tabular-nums" onChange={(e) => setNota(e.target.value)} />
        <FieldDescription id={`${id}-ayuda`}>{integrante.notaAjustada !== null ? "Déjala vacía para quitar el ajuste y aplicar la nota del grupo." : "Sustituye la nota del grupo solo para este integrante."}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-just`}>Justificación</FieldLabel>
        <Textarea id={`${id}-just`} value={justificacion} maxLength={500} required disabled={pendiente} onChange={(e) => setJustificacion(e.target.value)} />
        <FieldDescription>De 3 a 500 caracteres. Queda en el historial.</FieldDescription>
      </Field>
      <ErrorForm mensaje={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" disabled={pendiente} onClick={onCerrar}>
          Cancelar
        </Button>
        <Button type="submit" size="sm" disabled={pendiente || invalido}>
          {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
          {quitar ? "Quitar ajuste" : "Guardar ajuste"}
        </Button>
      </div>
    </form>
  )
}

function ArchivosRetroalimentacion({ entregaId, c, puede, publicadas, onActualizada, onCalificacion }: { entregaId: string; c: CalificacionDetalleApi; puede: boolean; publicadas: boolean; onActualizada: (e: Entrega) => void; onCalificacion: (c: CalificacionDetalleApi) => void }) {
  const vigentes = c.archivos.filter((a) => a.vigente)
  const retirados = c.archivos.filter((a) => !a.vigente)
  const [quitando, setQuitando] = useState<string | null>(null)
  const [motivo, setMotivo] = useState("")
  const quitar = useEscritura(onActualizada)
  if (!vigentes.length && !retirados.length && !puede) return null
  const motivoMal = publicadas ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs text-muted-foreground">Archivos de retroalimentación</span>
      {vigentes.length === 0 ? (
        <p className="text-xs text-muted-foreground">Sin archivos.</p>
      ) : (
        <ListaArchivos archivos={vigentes} urlDe={(a) => urlDescargaRetroalimentacion(c.id, a.archivoId)} etiqueta="Archivos de retroalimentación" />
      )}
      {puede && vigentes.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {vigentes.map((a) => (
            <Button key={a.archivoId} size="sm" variant="ghost" aria-label={`Quitar ${a.nombre}`} onClick={() => setQuitando(a.archivoId)}>
              <Trash2 data-icon="inline-start" />
              Quitar {a.nombre}
            </Button>
          ))}
        </div>
      )}
      {quitando && (
        <form
          noValidate
          className="flex flex-col gap-2 rounded-md border p-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (motivoMal) return
            quitar.ejecutar(() => quitarArchivoRetroalimentacionAction(entregaId, quitando, motivo, publicadas), "Archivo retirado", () => {
              setQuitando(null)
              setMotivo("")
            })
          }}
        >
          <p className="text-xs text-muted-foreground">El archivo dejará de verse para el estudiante. No se borra: queda en el historial.</p>
          {(publicadas || motivo) && <CampoMotivo id={`quitar-retro-${entregaId}`} valor={motivo} setValor={setMotivo} obligatorio={publicadas} />}
          <ErrorForm mensaje={quitar.error} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={quitar.pendiente} onClick={() => setQuitando(null)}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" variant="destructive" disabled={quitar.pendiente || motivoMal}>
              {quitar.pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
              Quitar archivo
            </Button>
          </div>
        </form>
      )}
      {puede && vigentes.length < MAX_ARCHIVOS_RETROALIMENTACION && <SubirRetroalimentacion entregaId={entregaId} publicadas={publicadas} onCalificacion={onCalificacion} />}
      {puede && vigentes.length >= MAX_ARCHIVOS_RETROALIMENTACION && <p className="text-xs text-muted-foreground">Llegaste al máximo de {MAX_ARCHIVOS_RETROALIMENTACION} archivos.</p>}
      {retirados.length > 0 && (
        <details className="rounded-md border p-2">
          <summary className={claseResumen}>Archivos retirados ({retirados.length})</summary>
          <div className="mt-2">
            <ListaArchivos archivos={retirados} urlDe={(a) => urlDescargaRetroalimentacion(c.id, a.archivoId)} etiqueta="Archivos de retroalimentación retirados" />
          </div>
        </details>
      )}
    </div>
  )
}

function SubirRetroalimentacion({ entregaId, publicadas, onCalificacion }: { entregaId: string; publicadas: boolean; onCalificacion: (c: CalificacionDetalleApi) => void }) {
  const entrada = useRef<HTMLInputElement>(null)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const id = `retro-archivo-${entregaId}`
  const motivoMal = publicadas ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (!archivo) return setError("Elige un archivo.")
    const problema = problemaDeArchivo(archivo)
    if (problema) return setError(problema)
    if (motivoMal) return setError("Escribe el motivo (de 3 a 500 caracteres).")
    setError(null)
    empezar(async () => {
      const r = await subirArchivoRetroalimentacion(entregaId, { archivo, motivo })
      if (!r.ok) {
        setError(r.mensaje)
        return
      }
      toast.success("Archivo agregado")
      // La subida devuelve la calificación actualizada: reemplaza la que muestra el diálogo.
      const nueva = aCalificacionDetalle(r.datos.calificacion)
      if (nueva) onCalificacion(nueva)
      setArchivo(null)
      setMotivo("")
      if (entrada.current) entrada.current.value = ""
    })
  }

  return (
    <form noValidate className="flex flex-col gap-2" onSubmit={enviar}>
      <Field>
        <FieldLabel htmlFor={id}>Agregar un archivo</FieldLabel>
        <Input id={id} ref={entrada} type="file" accept={ACCEPT_ENTREGA} disabled={pendiente} aria-describedby={`${id}-ayuda`} onChange={(e) => {
          const f = e.target.files?.[0]
          setError(f ? problemaDeArchivo(f) : null)
          setArchivo(f ?? null)
        }} />
        <FieldDescription id={`${id}-ayuda`}>
          {archivo ? `Elegido: ${archivo.name} (${tamanoLegible(archivo.size)}).` : `Por ejemplo, la entrega corregida. ${TEXTO_FORMATOS}; hasta ${TAMANO_MAXIMO_MB} MB; hasta ${MAX_ARCHIVOS_RETROALIMENTACION} archivos.`}
        </FieldDescription>
      </Field>
      {archivo && (publicadas || motivo) && <CampoMotivo id={id} valor={motivo} setValor={setMotivo} obligatorio={publicadas} />}
      <div role="status" aria-live="polite" className="text-xs text-muted-foreground">
        {pendiente && "Subiendo y analizando el archivo…"}
      </div>
      <ErrorForm mensaje={error} />
      {archivo && (
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={pendiente || motivoMal}>
            {pendiente ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Paperclip data-icon="inline-start" />}
            Subir archivo
          </Button>
        </div>
      )}
    </form>
  )
}

function HistorialCalificacion({ c }: { c: CalificacionDetalleApi }) {
  return (
    <details className="rounded-md border p-2">
      <summary className={claseResumen}>
        <History className="size-4 shrink-0" aria-hidden />
        Historial de la calificación ({c.historial.length})
      </summary>
      <ul className="mt-2 flex flex-col divide-y rounded-md border">
        {c.historial.map((h) => (
          <li key={h.version} className="flex flex-col gap-0.5 p-2 text-xs">
            <span className="text-sm font-medium break-words">
              {h.etiqueta} · {h.cambiadoEn.texto}
            </span>
            <span className="break-words text-muted-foreground">
              Por {nombrePersona(h.cambiadoPor)}
              {h.detalle ? ` · ${h.detalle}` : ""}
            </span>
            {h.motivo && (
              <span className="break-words">
                <span className="text-muted-foreground">Motivo: </span>
                {h.motivo}
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}
