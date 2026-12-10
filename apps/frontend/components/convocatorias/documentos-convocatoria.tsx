"use client"

import { useCallback, useEffect, useRef, useState, useTransition } from "react"
import { toast } from "sonner"
import { Archive, ChevronDown, ChevronRight, Download, FilePlus2, History, Pencil, RefreshCw, Undo2 } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { ToneBadge } from "@/components/status/status-badge"
import { ConfirmarCambio, type Confirmacion } from "@/components/institucional/comun"
import { ErrorForm } from "@/components/cursos/curso-detalle"
import { tamanoLegible } from "@/lib/actividades/tipos"
import { archivarDocumentoAction, editarDocumentoAction, listarDocumentosAction, restaurarDocumentoAction } from "@/lib/convocatorias/actions"
import {
  ACCEPT_DOCUMENTO,
  MAX_DOCUMENTOS_ACTIVOS,
  TEXTO_FORMATOS_DOCUMENTO,
  descripcionArchivo,
  etiquetaVisibilidad,
  problemaDeDocumento,
  type DocumentoConvocatoriaApi,
  type PersonaApi,
  type VersionDocumentoApi,
  type VisibilidadDocumento,
} from "@/lib/convocatorias/documentos"
import { reemplazarDocumentoConvocatoria, subirDocumentoConvocatoria } from "@/lib/convocatorias/subida-cliente"
import { fechaInstante, nombreCompleto } from "@/lib/cursos/tipos"
import { TAMANO_MAXIMO_MB } from "@/lib/postulaciones/tipos"

const OPCIONES_VISIBILIDAD = [
  { label: "Privado (solo gestión)", value: "privado" },
  { label: "Público (se ve en el catálogo)", value: "publico" },
]
const AVISO_PUBLICO = "Se podrá descargar sin iniciar sesión."

type Dialogo = { tipo: "subir" } | { tipo: "reemplazar"; doc: DocumentoConvocatoriaApi } | { tipo: "editar"; doc: DocumentoConvocatoriaApi }

const enlaceDescarga = (convocatoriaId: string, documentoId: string, versionId: string) =>
  `/descargas/convocatorias/${encodeURIComponent(convocatoriaId)}/${encodeURIComponent(documentoId)}/${encodeURIComponent(versionId)}`

function VisibilidadBadge({ visibilidad }: { visibilidad: VisibilidadDocumento }) {
  return <ToneBadge tone={visibilidad === "publico" ? "info" : "neutral"}>{etiquetaVisibilidad[visibilidad]}</ToneBadge>
}

/**
 * Documentos de la convocatoria (§5.3, D-309…D-316): públicos (catálogo) o privados (solo gestión). Reemplazar conserva las
 * versiones anteriores y archivar no destruye nada. En convocatorias cerradas o canceladas solo se consulta y se descarga.
 */
export function DocumentosConvocatoria({ convocatoriaId, soloLectura }: { convocatoriaId: string; soloLectura: boolean }) {
  const [documentos, setDocumentos] = useState<DocumentoConvocatoriaApi[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [archivados, setArchivados] = useState(false)
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())
  // `ultimo` conserva el contenido durante la animación de cierre; `n` reinicia el formulario en cada apertura.
  const [dialogoAbierto, setAbiertoDialogo] = useState(false)
  const [ultimo, setUltimo] = useState<{ d: Dialogo; n: number } | null>(null)
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null)
  const [pendiente, empezar] = useTransition()
  const ultima = useRef(0)
  // Foco al cerrar un diálogo: vuelve al botón que lo abrió; si ya no existe (p. ej. se archivó con «Ver archivados» apagado), al título.
  const titulo = useRef<HTMLHeadingElement>(null)
  const apertura = useRef<HTMLElement | null>(null)
  const enfocarFinal = () => (apertura.current?.isConnected ? apertura.current : titulo.current)
  const abrirDialogo = (d: Dialogo) => (e: React.MouseEvent<HTMLElement>) => {
    apertura.current = e.currentTarget
    setUltimo((u) => ({ d, n: (u?.n ?? 0) + 1 }))
    setAbiertoDialogo(true)
  }
  const cerrarDialogo = () => setAbiertoDialogo(false)
  const dialogo = ultimo?.d ?? null

  const cargar = useCallback(async () => {
    const n = ++ultima.current
    const r = await listarDocumentosAction(convocatoriaId, archivados).catch(() => ({ ok: false as const, mensaje: "No se pudo conectar con el servidor." }))
    if (n !== ultima.current) return
    if (r.ok) {
      setDocumentos(r.documentos)
      setError(null)
    } else {
      setError(r.mensaje)
    }
  }, [convocatoriaId, archivados])

  useEffect(() => {
    // Carga inicial y al cambiar «Ver archivados»; la respuesta se aplica de forma asíncrona.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar()
  }, [cargar])

  const activos = documentos?.filter((d) => d.estado === "activo").length ?? 0
  const llenos = activos >= MAX_DOCUMENTOS_ACTIVOS

  function alternarHistorial(id: string) {
    setAbiertos((prev) => {
      const s = new Set(prev)
      if (!s.delete(id)) s.add(id)
      return s
    })
  }

  function archivar(d: DocumentoConvocatoriaApi, e: React.MouseEvent<HTMLElement>) {
    apertura.current = e.currentTarget
    setConfirmacion({
      titulo: `¿Archivar «${d.titulo}»?`,
      descripcion: "Dejará de estar disponible, también en el catálogo si es público. No se borra nada: el documento y sus versiones se conservan y se puede restaurar.",
      accion: "Archivar",
      exito: "Documento archivado",
      motivo: "obligatorio",
      destructiva: true,
      alConfirmar: async (motivo) => {
        const r = await archivarDocumentoAction(convocatoriaId, d.id, motivo)
        if (r.ok) await cargar()
        return r
      },
    })
  }

  function restaurar(d: DocumentoConvocatoriaApi) {
    empezar(async () => {
      const r = await restaurarDocumentoAction(convocatoriaId, d.id)
      if (r.ok) {
        toast.success("Documento restaurado")
        await cargar()
      } else {
        toast.error("No se completó la operación", { description: r.mensaje })
      }
    })
  }

  return (
    <section aria-labelledby="titulo-documentos" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 id="titulo-documentos" ref={titulo} tabIndex={-1} className="font-medium outline-none">
          Documentos de la convocatoria
        </h3>
        <p className="text-sm text-muted-foreground">
          Los públicos se descargan desde el catálogo sin iniciar sesión; los privados son solo para la gestión. Formatos: {TEXTO_FORMATOS_DOCUMENTO} (hasta {TAMANO_MAXIMO_MB} MB).
        </p>
      </div>

      {soloLectura && (
        <Alert>
          <AlertTitle>Solo lectura</AlertTitle>
          <AlertDescription>Una convocatoria cerrada o cancelada ya no admite cambios en sus documentos. Puedes consultarlos y descargarlos.</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {!soloLectura && (
          <Button size="sm" disabled={llenos || documentos === null} onClick={abrirDialogo({ tipo: "subir" })}>
            <FilePlus2 data-icon="inline-start" />
            Subir documento
          </Button>
        )}
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={archivados} onCheckedChange={setArchivados} />
          Ver archivados
        </label>
        {!soloLectura && documentos && (
          <span className="text-xs text-muted-foreground tabular-nums sm:ml-auto">
            {activos} de {MAX_DOCUMENTOS_ACTIVOS} documentos activos
          </span>
        )}
      </div>
      {!soloLectura && llenos && (
        <p className="text-xs text-muted-foreground">Llegaste al límite de {MAX_DOCUMENTOS_ACTIVOS} documentos activos: archiva alguno para agregar otro.</p>
      )}

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription className="flex flex-wrap items-center gap-2">
            {error}
            <Button size="xs" variant="outline" onClick={() => void cargar()}>
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div aria-live="polite">
        {documentos === null && !error && <p className="text-sm text-muted-foreground">Cargando documentos…</p>}
        {documentos?.length === 0 && (
          <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            {archivados ? "Esta convocatoria no tiene documentos." : "Todavía no tiene documentos activos."}
          </p>
        )}
      </div>

      {documentos && documentos.length > 0 && (
        <ul className="flex flex-col divide-y rounded-xl border">
          {documentos.map((d) => {
            const v = d.versionVigente
            const archivado = d.estado === "archivado"
            const abierto = abiertos.has(d.id)
            return (
              <li key={d.id} className="flex flex-col gap-2 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 break-words text-sm font-medium">{d.titulo}</span>
                  <VisibilidadBadge visibilidad={d.visibilidad} />
                  {archivado && <ToneBadge tone="warning">Archivado</ToneBadge>}
                </div>
                {d.descripcion && <p className="text-xs text-muted-foreground">{d.descripcion}</p>}
                {v && (
                  <p className="break-words text-xs text-muted-foreground">
                    Versión {v.numero} · {descripcionArchivo(v.nombre, v.tamano)} · {fechaInstante(v.creadoEn)} · Subido por {nombreCompleto(v.subidoPor)}
                  </p>
                )}
                {archivado && d.archivadoEn && (
                  <p className="text-xs text-muted-foreground">
                    Archivado el {fechaInstante(d.archivadoEn)}
                    {d.archivadoPor ? ` por ${nombreCompleto(d.archivadoPor)}` : ""}
                    {d.motivoArchivo ? `. Motivo: ${d.motivoArchivo}` : ""}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {v && (
                    <Button variant="outline" size="sm" render={<a href={enlaceDescarga(convocatoriaId, d.id, v.id)} download />} aria-label={`Descargar ${d.titulo} (${descripcionArchivo(v.nombre, v.tamano)})`}>
                      <Download data-icon="inline-start" />
                      Descargar
                    </Button>
                  )}
                  {!soloLectura && !archivado && (
                    <>
                      <Button variant="outline" size="sm" aria-label={`Reemplazar ${d.titulo}`} onClick={abrirDialogo({ tipo: "reemplazar", doc: d })}>
                        <RefreshCw data-icon="inline-start" />
                        Reemplazar
                      </Button>
                      <Button variant="ghost" size="sm" aria-label={`Editar ${d.titulo}`} onClick={abrirDialogo({ tipo: "editar", doc: d })}>
                        <Pencil data-icon="inline-start" />
                        Editar
                      </Button>
                      <Button variant="ghost" size="sm" aria-label={`Archivar ${d.titulo}`} onClick={(e) => archivar(d, e)}>
                        <Archive data-icon="inline-start" />
                        Archivar
                      </Button>
                    </>
                  )}
                  {!soloLectura && archivado && (
                    <Button variant="outline" size="sm" aria-label={`Restaurar ${d.titulo}`} disabled={pendiente || llenos} onClick={() => restaurar(d)}>
                      <Undo2 data-icon="inline-start" />
                      Restaurar
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={abierto}
                    aria-controls={`historial-${d.id}`}
                    aria-label={`Historial de versiones de ${d.titulo} (${d.versiones.length})`}
                    onClick={() => alternarHistorial(d.id)}
                  >
                    {abierto ? <ChevronDown data-icon="inline-start" /> : <ChevronRight data-icon="inline-start" />}
                    <History data-icon="inline-start" />
                    Versiones ({d.versiones.length})
                  </Button>
                </div>
                <Historial id={`historial-${d.id}`} abierto={abierto} convocatoriaId={convocatoriaId} documento={d} />
              </li>
            )
          })}
        </ul>
      )}

      {dialogo?.tipo === "subir" && <DialogoSubir key={ultimo?.n} open={dialogoAbierto} convocatoriaId={convocatoriaId} onCerrar={cerrarDialogo} onListo={cargar} finalFocus={enfocarFinal} />}
      {dialogo?.tipo === "reemplazar" && <DialogoReemplazar key={ultimo?.n} open={dialogoAbierto} convocatoriaId={convocatoriaId} doc={dialogo.doc} onCerrar={cerrarDialogo} onListo={cargar} finalFocus={enfocarFinal} />}
      {dialogo?.tipo === "editar" && <DialogoEditar key={ultimo?.n} open={dialogoAbierto} convocatoriaId={convocatoriaId} doc={dialogo.doc} onCerrar={cerrarDialogo} onListo={cargar} finalFocus={enfocarFinal} />}
      <ConfirmarCambio confirmacion={confirmacion} onClose={() => setConfirmacion(null)} finalFocus={enfocarFinal} />
    </section>
  )
}

function Historial({ id, abierto, convocatoriaId, documento }: { id: string; abierto: boolean; convocatoriaId: string; documento: DocumentoConvocatoriaApi }) {
  return (
    <ol id={id} hidden={!abierto} aria-label={`Versiones de ${documento.titulo}`} className={`${abierto ? "flex" : ""} flex-col divide-y rounded-xl bg-muted/40 text-xs`}>
      {documento.versiones.map((v: VersionDocumentoApi) => (
        <li key={v.id} className="flex flex-wrap items-start justify-between gap-2 p-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2 font-medium">
              Versión {v.numero}
              {v.vigente && <ToneBadge tone="success">Vigente</ToneBadge>}
            </span>
            <span className="break-words text-muted-foreground">
              {v.nombre} · {descripcionArchivo(v.nombre, v.tamano)}
            </span>
            <span className="text-muted-foreground">
              {fechaInstante(v.creadoEn)} · {quien(v.subidoPor)}
              {v.retiradoEn ? ` · Reemplazada el ${fechaInstante(v.retiradoEn)}` : ""}
            </span>
            {v.motivo && <span className="text-muted-foreground">Motivo: {v.motivo}</span>}
          </div>
          <Button
            variant="outline"
            size="sm"
            render={<a href={enlaceDescarga(convocatoriaId, documento.id, v.id)} download />}
            aria-label={`Descargar la versión ${v.numero} de ${documento.titulo} (${descripcionArchivo(v.nombre, v.tamano)})`}
          >
            <Download data-icon="inline-start" />
            Descargar
          </Button>
        </li>
      ))}
    </ol>
  )
}

const quien = (p: PersonaApi) => `Subida por ${nombreCompleto(p)}`

/** Campo de archivo con las comprobaciones previas; el backend vuelve a validar y analiza el contenido. */
function CampoArchivo({ id, archivo, onElegir, deshabilitado }: { id: string; archivo: File | null; onElegir: (f: File | null) => void; deshabilitado: boolean }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>Archivo</FieldLabel>
      <Input id={id} type="file" accept={ACCEPT_DOCUMENTO} disabled={deshabilitado} aria-describedby={`${id}-ayuda`} onChange={(e) => onElegir(e.target.files?.[0] ?? null)} />
      <FieldDescription id={`${id}-ayuda`}>
        {archivo ? `Elegido: ${archivo.name} (${tamanoLegible(archivo.size)}).` : `${TEXTO_FORMATOS_DOCUMENTO}; hasta ${TAMANO_MAXIMO_MB} MB. Se analiza antes de guardarse.`}
      </FieldDescription>
    </Field>
  )
}

function SelectorVisibilidad({ id, valor, onCambio, deshabilitado }: { id: string; valor: VisibilidadDocumento; onCambio: (v: VisibilidadDocumento) => void; deshabilitado: boolean }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>Visibilidad</FieldLabel>
      <Select items={OPCIONES_VISIBILIDAD} value={valor} disabled={deshabilitado} onValueChange={(v) => onCambio((v as VisibilidadDocumento | null) ?? "privado")}>
        <SelectTrigger id={id} className="w-full" aria-describedby={`${id}-ayuda`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {OPCIONES_VISIBILIDAD.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <FieldDescription id={`${id}-ayuda`}>{valor === "publico" ? `Público: aparece en el catálogo. ${AVISO_PUBLICO}` : "Privado: solo lo ve la gestión."}</FieldDescription>
    </Field>
  )
}

/** Aviso de D-315: hacer público un documento pide confirmación expresa; el interruptor queda asociado al texto. */
function AvisoPublico({ id, confirmado, onCambio, deshabilitado }: { id: string; confirmado: boolean; onCambio: (v: boolean) => void; deshabilitado: boolean }) {
  return (
    <Alert>
      <AlertTitle>¿Hacer público este documento?</AlertTitle>
      <AlertDescription>
        <span id={`${id}-texto`}>{AVISO_PUBLICO} Aparecerá en el catálogo de convocatorias.</span>
        <label className="mt-2 flex items-center gap-2 text-foreground">
          <Switch checked={confirmado} disabled={deshabilitado} aria-describedby={`${id}-texto`} onCheckedChange={onCambio} />
          Entiendo que se podrá descargar sin iniciar sesión
        </label>
      </AlertDescription>
    </Alert>
  )
}

function DialogoSubir({ convocatoriaId, onCerrar, onListo, finalFocus, open }: { open: boolean; convocatoriaId: string; onCerrar: () => void; onListo: () => Promise<void>; finalFocus: () => HTMLElement | null | undefined }) {
  const [archivo, setArchivo] = useState<File | null>(null)
  const [titulo, setTitulo] = useState("")
  const [descripcion, setDescripcion] = useState("")
  const [visibilidad, setVisibilidad] = useState<VisibilidadDocumento>("privado")
  // Ampliación provisional de D-315: crear un documento como público también pide confirmación expresa.
  const [confirmado, setConfirmado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const esPublico = visibilidad === "publico"

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (esPublico && !confirmado) return setError("Confirma que el documento se podrá descargar sin iniciar sesión.")
    if (!archivo) return setError("Elige un archivo.")
    if (!titulo.trim()) return setError("Escribe el título del documento.")
    const problema = problemaDeDocumento(archivo)
    if (problema) return setError(problema)
    setError(null)
    empezar(async () => {
      const r = await subirDocumentoConvocatoria(convocatoriaId, { archivo, titulo, visibilidad, descripcion })
      if (!r.ok) {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
        return
      }
      toast.success("Documento agregado")
      await onListo()
      onCerrar()
    })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pendiente && onCerrar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" finalFocus={finalFocus}>
        <form className="flex flex-col gap-4" onSubmit={enviar} noValidate>
          <DialogHeader>
            <DialogTitle>Subir un documento</DialogTitle>
            <DialogDescription>Un archivo por documento. Después puedes reemplazarlo por una versión nueva sin perder las anteriores.</DialogDescription>
          </DialogHeader>
          <CampoArchivo id="doc-archivo" archivo={archivo} onElegir={(f) => { setArchivo(f); setError(f ? problemaDeDocumento(f) : null) }} deshabilitado={pendiente} />
          <Field>
            <FieldLabel htmlFor="doc-titulo">Título</FieldLabel>
            <Input id="doc-titulo" value={titulo} maxLength={200} required disabled={pendiente} onChange={(e) => setTitulo(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="doc-descripcion">Descripción (opcional)</FieldLabel>
            <Textarea id="doc-descripcion" value={descripcion} maxLength={1000} disabled={pendiente} onChange={(e) => setDescripcion(e.target.value)} />
          </Field>
          <SelectorVisibilidad
            id="doc-visibilidad"
            valor={visibilidad}
            onCambio={(v) => {
              setVisibilidad(v)
              setConfirmado(false)
            }}
            deshabilitado={pendiente}
          />
          {esPublico && <AvisoPublico id="doc-publico" confirmado={confirmado} onCambio={setConfirmado} deshabilitado={pendiente} />}
          <div role="status" aria-live="polite" className="text-xs text-muted-foreground">
            {pendiente && "Subiendo y analizando el archivo…"}
          </div>
          <ErrorForm mensaje={error} />
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pendiente} onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pendiente || (esPublico && !confirmado)}>
              {pendiente ? "Subiendo…" : "Subir documento"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DialogoReemplazar({ convocatoriaId, doc, onCerrar, onListo, finalFocus, open }: { open: boolean; convocatoriaId: string; doc: DocumentoConvocatoriaApi; onCerrar: () => void; onListo: () => Promise<void>; finalFocus: () => HTMLElement | null | undefined }) {
  const [archivo, setArchivo] = useState<File | null>(null)
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (!archivo) return setError("Elige el archivo nuevo.")
    const problema = problemaDeDocumento(archivo)
    if (problema) return setError(problema)
    setError(null)
    empezar(async () => {
      const r = await reemplazarDocumentoConvocatoria(convocatoriaId, doc.id, { archivo, motivo })
      if (!r.ok) {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
        return
      }
      toast.success("Documento reemplazado")
      await onListo()
      onCerrar()
    })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pendiente && onCerrar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" finalFocus={finalFocus}>
        <form className="flex flex-col gap-4" onSubmit={enviar} noValidate>
          <DialogHeader>
            <DialogTitle>Reemplazar «{doc.titulo}»</DialogTitle>
            <DialogDescription>
              El archivo nuevo será la versión {(doc.versionVigente?.numero ?? 0) + 1}. La versión actual se conserva en el historial.
            </DialogDescription>
          </DialogHeader>
          <CampoArchivo id="reemplazo-archivo" archivo={archivo} onElegir={(f) => { setArchivo(f); setError(f ? problemaDeDocumento(f) : null) }} deshabilitado={pendiente} />
          <Field>
            <FieldLabel htmlFor="reemplazo-motivo">Motivo (opcional)</FieldLabel>
            <Textarea id="reemplazo-motivo" value={motivo} maxLength={500} disabled={pendiente} aria-describedby="reemplazo-motivo-ayuda" onChange={(e) => setMotivo(e.target.value)} />
            <FieldDescription id="reemplazo-motivo-ayuda">Hasta 500 caracteres. Queda en el historial y en la auditoría.</FieldDescription>
          </Field>
          <div role="status" aria-live="polite" className="text-xs text-muted-foreground">
            {pendiente && "Subiendo y analizando el archivo…"}
          </div>
          <ErrorForm mensaje={error} />
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pendiente} onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pendiente}>
              {pendiente ? "Subiendo…" : "Reemplazar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DialogoEditar({ convocatoriaId, doc, onCerrar, onListo, finalFocus, open }: { open: boolean; convocatoriaId: string; doc: DocumentoConvocatoriaApi; onCerrar: () => void; onListo: () => Promise<void>; finalFocus: () => HTMLElement | null | undefined }) {
  const [titulo, setTitulo] = useState(doc.titulo)
  const [descripcion, setDescripcion] = useState(doc.descripcion ?? "")
  const [visibilidad, setVisibilidad] = useState<VisibilidadDocumento>(doc.visibilidad)
  // D-315: pasar de privado a público pide confirmación expresa.
  const [confirmado, setConfirmado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const haciaPublico = doc.visibilidad === "privado" && visibilidad === "publico"

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (!titulo.trim()) return setError("Escribe el título del documento.")
    if (haciaPublico && !confirmado) return setError("Confirma que el documento se podrá descargar sin iniciar sesión.")
    setError(null)
    empezar(async () => {
      const r = await editarDocumentoAction(convocatoriaId, doc.id, { titulo, descripcion, visibilidad })
      if (!r.ok) {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
        return
      }
      toast.success("Documento actualizado")
      await onListo()
      onCerrar()
    })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pendiente && onCerrar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" finalFocus={finalFocus}>
        <form className="flex flex-col gap-4" onSubmit={enviar} noValidate>
          <DialogHeader>
            <DialogTitle>Editar «{doc.titulo}»</DialogTitle>
            <DialogDescription>Cambia el título, la descripción o la visibilidad. Para cambiar el archivo, usa «Reemplazar».</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="editar-titulo">Título</FieldLabel>
            <Input id="editar-titulo" value={titulo} maxLength={200} required disabled={pendiente} onChange={(e) => setTitulo(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="editar-descripcion">Descripción (opcional)</FieldLabel>
            <Textarea id="editar-descripcion" value={descripcion} maxLength={1000} disabled={pendiente} onChange={(e) => setDescripcion(e.target.value)} />
          </Field>
          <SelectorVisibilidad
            id="editar-visibilidad"
            valor={visibilidad}
            onCambio={(v) => {
              setVisibilidad(v)
              setConfirmado(false)
            }}
            deshabilitado={pendiente}
          />
          {haciaPublico && <AvisoPublico id="editar-publico" confirmado={confirmado} onCambio={setConfirmado} deshabilitado={pendiente} />}
          <ErrorForm mensaje={error} />
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pendiente} onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pendiente || (haciaPublico && !confirmado)}>
              {pendiente ? "Guardando…" : haciaPublico ? "Guardar y hacer público" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
