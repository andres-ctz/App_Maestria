"use client"

import { LOCALE } from "@/lib/config/region"
import { useEffect, useId, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Archive, Ban, Check, Copy, History, Loader2, LibraryBig, Pencil, Plus, Tags, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { Pie } from "@/components/cursos/curso-detalle"
import { CampoMotivo } from "@/components/cursos/tutores-curso"
import { CampoSelect, TextoLargo, useDialogos } from "@/components/actividades/comunes"
import { ErrorFormulario, TipoBadge, claseEnlace, useAccionEvaluacion } from "@/components/evaluaciones/comunes"
import { archivarPreguntaAction, cargarBancoAction, cargarPreguntaAction, copiarPreguntasAction, crearTemaAction, editarTemaAction, guardarPreguntaAction } from "@/lib/evaluaciones/actions"
import {
  FORMATOS_ADJUNTO,
  MAX_ADJUNTOS_RESPUESTA,
  MAX_ENUNCIADO,
  MAX_OPCIONES,
  MAX_RESPUESTA_MODELO,
  MAX_TAMANO_ADJUNTO_MB,
  MIN_TAMANO_ADJUNTO_MB,
  MAX_TEMA,
  MAX_TEXTO_OPCION,
  MIN_OPCIONES,
  TIPOS_PREGUNTA,
  esAbierta,
  etiquetaTipo,
  longitudTexto,
  revisarPregunta,
  verdaderaDe,
  type BancoApi,
  type ConfigAdjuntosApi,
  type DatosPregunta,
  type OpcionTutorApi,
  type PreguntaApi,
  type TemaApi,
  type TipoPreguntaApi,
} from "@/lib/evaluaciones/tipos"

type Dialogo =
  | { t: "pregunta"; pregunta?: PreguntaApi }
  | { t: "versiones"; pregunta: PreguntaApi }
  | { t: "archivar"; pregunta: PreguntaApi }
  | { t: "tema"; tema?: TemaApi }
  | { t: "copiar" }

export interface AsignaturaOrigen {
  id: string
  nombre: string
  curso: string
}

const TODOS = "todos"
const SIN_TEMA = "sin-tema"

/** Banco de preguntas de una asignatura (D-185…D-187): lo comparten los tutores de la asignatura. */
export function BancoPreguntas({ banco, mostrandoArchivadas, otras }: { banco: BancoApi; mostrandoArchivadas: boolean; otras: AsignaturaOrigen[] }) {
  const dlg = useDialogos<Dialogo>()
  const [tema, setTema] = useState(TODOS)
  const puede = !banco.soloLectura
  const rutaBase = `/tutor/evaluaciones/${encodeURIComponent(banco.asignatura.id)}/banco`
  const visibles = banco.preguntas.filter((p) => (tema === TODOS ? true : tema === SIN_TEMA ? p.tema === null : p.tema?.id === tema))
  const itemsTema = [{ value: TODOS, label: "Todos los temas" }, { value: SIN_TEMA, label: "Sin tema" }, ...banco.temas.map((t) => ({ value: t.id, label: `${t.nombre} (${t.totalPreguntas})` }))]
  const d = dlg.d

  return (
    <section aria-labelledby="titulo-banco" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="titulo-banco" ref={dlg.encabezado} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance break-words outline-none">
            Banco de preguntas de {banco.asignatura.nombre}
          </h1>
          <p className="text-sm break-words text-muted-foreground">{banco.curso.nombre}</p>
        </div>
        {puede && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={dlg.abrir({ t: "tema" })}>
              <Tags data-icon="inline-start" />
              Nuevo tema
            </Button>
            <Button variant="outline" onClick={dlg.abrir({ t: "copiar" })} disabled={otras.length === 0}>
              <Copy data-icon="inline-start" />
              Copiar de otra asignatura
            </Button>
            <Button onClick={dlg.abrir({ t: "pregunta" })}>
              <Plus data-icon="inline-start" />
              Nueva pregunta
            </Button>
          </div>
        )}
      </div>

      {banco.soloLectura && (
        <Alert role="note">
          <Ban />
          <AlertTitle>Solo lectura</AlertTitle>
          <AlertDescription>Con el curso en este estado solo puedes consultar el banco.</AlertDescription>
        </Alert>
      )}

      {banco.temas.length > 0 && (
        <section aria-label="Temas" className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">Temas</h2>
          <ul className="flex flex-wrap gap-2">
            {banco.temas.map((t) => (
              <li key={t.id} className="flex items-center gap-1 rounded-md border px-2 py-1 text-xs">
                <span className="break-words">
                  {t.nombre} ({t.totalPreguntas})
                </span>
                {puede && (
                  <Button variant="ghost" size="icon-xs" aria-label={`Renombrar el tema ${t.nombre}`} onClick={dlg.abrir({ t: "tema", tema: t })}>
                    <Pencil />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full sm:max-w-xs">
          <CampoSelect id="banco-tema" etiqueta="Filtrar por tema" items={itemsTema} valor={tema} setValor={(v) => setTema(v || TODOS)} placeholder="Todos los temas" />
        </div>
        <Link href={mostrandoArchivadas ? rutaBase : `${rutaBase}?archivadas=true`} className={`${claseEnlace} text-sm`}>
          {mostrandoArchivadas ? "Ocultar las preguntas archivadas" : "Mostrar también las archivadas"}
        </Link>
      </div>

      {visibles.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LibraryBig />
            </EmptyMedia>
            <EmptyTitle>{banco.preguntas.length === 0 ? "El banco está vacío" : "Ninguna pregunta coincide con el filtro"}</EmptyTitle>
            <EmptyDescription>{banco.preguntas.length === 0 ? (puede ? "Crea preguntas de selección, verdadero o falso o de respuesta abierta, o copia las de otra asignatura." : "No hay nada que consultar por ahora.") : "Elige otro tema."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {visibles.map((p) => (
            <li key={p.id}>
              <FilaPregunta pregunta={p} puede={puede} abrir={dlg.abrir} />
            </li>
          ))}
        </ul>
      )}

      <Dialog open={dlg.abierto} onOpenChange={(o) => !o && dlg.cerrar()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" finalFocus={dlg.enfocarFinal}>
          {d?.t === "pregunta" && <DialogoPregunta key={dlg.ultimo?.n} asignaturaId={banco.asignatura.id} pregunta={d.pregunta} temas={banco.temas} onCerrar={dlg.cerrar} />}
          {d?.t === "versiones" && <DialogoVersiones key={dlg.ultimo?.n} pregunta={d.pregunta} onCerrar={dlg.cerrar} />}
          {d?.t === "archivar" && <DialogoArchivar key={dlg.ultimo?.n} pregunta={d.pregunta} onCerrar={dlg.cerrar} />}
          {d?.t === "tema" && <DialogoTema key={dlg.ultimo?.n} asignaturaId={banco.asignatura.id} tema={d.tema} onCerrar={dlg.cerrar} />}
          {d?.t === "copiar" && <DialogoCopiar key={dlg.ultimo?.n} destinoId={banco.asignatura.id} otras={otras} onCerrar={dlg.cerrar} />}
        </DialogContent>
      </Dialog>
    </section>
  )
}

function FilaPregunta({ pregunta: p, puede, abrir }: { pregunta: PreguntaApi; puede: boolean; abrir: (d: Dialogo) => (e: React.MouseEvent<HTMLElement>) => void }) {
  return (
    <Card size="sm">
      <CardContent className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <TipoBadge tipo={p.tipo} />
          {p.tema && <ToneBadge tone="info">{p.tema.nombre}</ToneBadge>}
          <ToneBadge tone="neutral">Versión {p.versionActual}</ToneBadge>
          {p.archivada && <ToneBadge tone="warning">Archivada</ToneBadge>}
        </div>
        <TextoLargo className="line-clamp-3">{p.enunciado}</TextoLargo>
        {esAbierta(p.tipo) ? (
          <DatosAbierta adjuntos={p.adjuntos} respuestaModelo={p.respuestaModelo} />
        ) : (
          <ul aria-label="Opciones" className="flex flex-col gap-0.5 text-xs">
            {p.opciones.map((o) => (
              <li key={o.id} className="flex items-start gap-1.5 break-words">
                {o.correcta ? <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden /> : <span className="size-3.5 shrink-0" aria-hidden />}
                <span>
                  {o.texto}
                  {o.correcta && <span className="ml-1 font-medium">(correcta)</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          {p.enEvaluaciones === 0 ? "Sin usar en evaluaciones" : `Usada en ${p.enEvaluaciones} ${p.enEvaluaciones === 1 ? "evaluación" : "evaluaciones"}`} · creada por {p.creadaPor} el {p.creadaEn.texto}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={abrir({ t: "versiones", pregunta: p })}>
            <History data-icon="inline-start" />
            Versiones
          </Button>
          {puede && !p.archivada && (
            <>
              <Button variant="outline" size="sm" onClick={abrir({ t: "pregunta", pregunta: p })}>
                <Pencil data-icon="inline-start" />
                Editar
              </Button>
              <Button variant="ghost" size="sm" onClick={abrir({ t: "archivar", pregunta: p })}>
                <Archive data-icon="inline-start" />
                Archivar
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

/** Lo propio de una pregunta abierta: qué adjuntos admite y su respuesta modelo (D-209, D-214). */
function DatosAbierta({ adjuntos, respuestaModelo }: { adjuntos: ConfigAdjuntosApi | null; respuestaModelo: string | null }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 text-xs">
      <p className="break-words">
        {adjuntos
          ? `Admite adjuntos: ${adjuntos.formatos.map((f) => f.toUpperCase()).join(", ")}; hasta ${adjuntos.maxArchivos} ${adjuntos.maxArchivos === 1 ? "archivo" : "archivos"} de ${adjuntos.tamanoMaximoMb} MB.`
          : "No admite adjuntos."}
      </p>
      {respuestaModelo ? (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium">Respuesta modelo</span>
          <TextoLargo className="line-clamp-3">{respuestaModelo}</TextoLargo>
        </div>
      ) : (
        <p className="text-muted-foreground">Sin respuesta modelo.</p>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ editor de pregunta
interface OpcionEditable {
  uid: number
  texto: string
  correcta: boolean
}

let contadorUid = 0
const nuevaOpcion = (texto = "", correcta = false): OpcionEditable => ({ uid: ++contadorUid, texto, correcta })

function DialogoPregunta({ asignaturaId, pregunta, temas, onCerrar }: { asignaturaId: string; pregunta?: PreguntaApi; temas: TemaApi[]; onCerrar: (huboCambio?: boolean) => void }) {
  const idBase = useId()
  const [tipo, setTipo] = useState<TipoPreguntaApi>(pregunta?.tipo ?? "seleccion_unica")
  const [temaId, setTemaId] = useState(pregunta?.tema?.id ?? SIN_TEMA)
  const [enunciado, setEnunciado] = useState(pregunta?.enunciado ?? "")
  const [opciones, setOpciones] = useState<OpcionEditable[]>(() =>
    pregunta && pregunta.tipo !== "verdadero_falso" ? pregunta.opciones.map((o: OpcionTutorApi) => nuevaOpcion(o.texto, o.correcta)) : [nuevaOpcion(), nuevaOpcion(), nuevaOpcion(), nuevaOpcion()],
  )
  const [verdadera, setVerdadera] = useState<boolean | null>(pregunta ? verdaderaDe(pregunta) : null)
  const [admiteAdjuntos, setAdmiteAdjuntos] = useState(Boolean(pregunta?.adjuntos))
  const [formatos, setFormatos] = useState<string[]>(pregunta?.adjuntos?.formatos ?? [])
  const [tamano, setTamano] = useState(String(pregunta?.adjuntos?.tamanoMaximoMb ?? 10))
  const [maxArchivos, setMaxArchivos] = useState(String(pregunta?.adjuntos?.maxArchivos ?? 1))
  const [respuestaModelo, setRespuestaModelo] = useState(pregunta?.respuestaModelo ?? "")
  const [motivo, setMotivo] = useState("")
  const [problema, setProblema] = useState<{ campo: string; mensaje: string } | null>(null)
  const { error, setError, pendiente, ejecutar } = useAccionEvaluacion(onCerrar)
  const edita = Boolean(pregunta)
  const idError = `${idBase}-error`
  const invalido = (campo: string) => (problema?.campo === campo ? true : undefined)
  const descrito = (campo: string) => (problema?.campo === campo ? idError : undefined)

  const datos: DatosPregunta = {
    tipo,
    enunciado,
    temaId: temaId === SIN_TEMA ? null : temaId,
    opciones: tipo === "verdadero_falso" || esAbierta(tipo) ? [] : opciones.map((o) => ({ texto: o.texto, correcta: o.correcta })),
    verdadera: tipo === "verdadero_falso" ? verdadera : null,
    ...(esAbierta(tipo) ? { adjuntos: admiteAdjuntos ? { formatos, tamanoMaximoMb: Number(tamano), maxArchivos: Number(maxArchivos) } : null, respuestaModelo } : {}),
    motivo: motivo.trim() || null,
  }

  function cambiarTipo(nuevo: TipoPreguntaApi) {
    setTipo(nuevo)
    // Al pasar a selección única solo puede quedar una correcta.
    if (nuevo === "seleccion_unica") {
      let ya = false
      setOpciones((os) => os.map((o) => (o.correcta && !ya ? ((ya = true), o) : { ...o, correcta: false })))
    }
  }

  function marcar(uid: number, correcta: boolean) {
    setOpciones((os) => os.map((o) => (o.uid === uid ? { ...o, correcta } : tipo === "seleccion_unica" && correcta ? { ...o, correcta: false } : o)))
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const p = revisarPregunta(datos)
    setProblema(p)
    if (p) return
    ejecutar(() => guardarPreguntaAction(asignaturaId, pregunta?.id ?? null, datos), edita ? "Pregunta actualizada: se creó una versión nueva" : "Pregunta creada")
  }

  const itemsTema = [{ value: SIN_TEMA, label: "Sin tema" }, ...temas.map((t) => ({ value: t.id, label: t.nombre }))]

  return (
    <form className="flex flex-col gap-4" onSubmit={enviar} noValidate>
      <DialogHeader>
        <DialogTitle>{edita ? "Editar la pregunta" : "Nueva pregunta"}</DialogTitle>
        <DialogDescription>
          {edita
            ? "Guardar crea una versión nueva con todos los datos tal como los ves. Las evaluaciones que ya usan la pregunta conservan su versión; puedes actualizarlas desde la evaluación mientras no tenga intentos. El tipo no cambia."
            : "Elige el tipo y escribe el enunciado. En las de selección marca la respuesta correcta; las abiertas se revisan a mano."}
        </DialogDescription>
      </DialogHeader>

      <CampoSelect
        id={`${idBase}-tipo`}
        etiqueta="Tipo de pregunta"
        items={TIPOS_PREGUNTA.map((t) => ({ value: t, label: etiquetaTipo[t] }))}
        valor={tipo}
        setValor={(v) => cambiarTipo(v as TipoPreguntaApi)}
        placeholder="Elige el tipo"
        disabled={edita}
      />
      <CampoSelect id={`${idBase}-tema`} etiqueta="Tema (opcional)" items={itemsTema} valor={temaId} setValor={(v) => setTemaId(v || SIN_TEMA)} placeholder="Sin tema" />
      <Field>
        <FieldLabel htmlFor={`${idBase}-enunciado`}>Enunciado</FieldLabel>
        <Textarea id={`${idBase}-enunciado`} className="min-h-24" value={enunciado} maxLength={MAX_ENUNCIADO} required aria-invalid={invalido("enunciado")} aria-describedby={descrito("enunciado")} onChange={(e) => setEnunciado(e.target.value)} />
        <FieldDescription>Texto plano: los saltos de línea se conservan.</FieldDescription>
      </Field>

      {esAbierta(tipo) ? (
        <>
          <Field>
            <FieldLabel htmlFor={`${idBase}-modelo`}>Respuesta modelo (opcional)</FieldLabel>
            <Textarea
              id={`${idBase}-modelo`}
              className="min-h-20"
              value={respuestaModelo}
              aria-invalid={invalido("respuestaModelo")}
              aria-describedby={`${idBase}-modelo-ayuda ${descrito("respuestaModelo") ?? ""}`.trim()}
              onChange={(e) => setRespuestaModelo(e.target.value)}
            />
            <FieldDescription id={`${idBase}-modelo-ayuda`}>
              Guía para quien revisa; el estudiante la ve solo cuando la evaluación muestra las respuestas correctas. {longitudTexto(respuestaModelo).toLocaleString(LOCALE)} de {MAX_RESPUESTA_MODELO.toLocaleString(LOCALE)} caracteres.
            </FieldDescription>
          </Field>
          <FieldSet aria-describedby={descrito("adjuntos") ?? descrito("tamanoMaximoMb") ?? descrito("maxArchivos")}>
            <FieldLegend variant="label">Adjuntos de la respuesta</FieldLegend>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={admiteAdjuntos} onChange={(e) => setAdmiteAdjuntos(e.target.checked)} className="size-4 shrink-0 accent-primary" />
              Admite adjuntos
            </label>
            {admiteAdjuntos && (
              <div className="flex flex-col gap-3">
                <FieldSet>
                  <FieldLegend variant="label">Formatos admitidos</FieldLegend>
                  <ul className="flex flex-wrap gap-x-4 gap-y-1">
                    {FORMATOS_ADJUNTO.map((f) => (
                      <li key={f}>
                        <label className="flex min-h-11 items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={formatos.includes(f)}
                            aria-invalid={invalido("adjuntos")}
                            onChange={(e) => setFormatos((fs) => (e.target.checked ? [...fs.filter((x) => x !== f), f] : fs.filter((x) => x !== f)))}
                            className="size-4 shrink-0 accent-primary"
                          />
                          {f.toUpperCase()}
                        </label>
                      </li>
                    ))}
                  </ul>
                </FieldSet>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor={`${idBase}-tamano`}>Tamaño máximo por archivo (MB)</FieldLabel>
                    <Input id={`${idBase}-tamano`} type="number" inputMode="numeric" min={MIN_TAMANO_ADJUNTO_MB} max={MAX_TAMANO_ADJUNTO_MB} step={1} value={tamano} aria-invalid={invalido("tamanoMaximoMb")} onChange={(e) => setTamano(e.target.value)} />
                    <FieldDescription>De {MIN_TAMANO_ADJUNTO_MB} a {MAX_TAMANO_ADJUNTO_MB} MB.</FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${idBase}-max-archivos`}>Cantidad de archivos</FieldLabel>
                    <Input id={`${idBase}-max-archivos`} type="number" inputMode="numeric" min={1} max={MAX_ADJUNTOS_RESPUESTA} step={1} value={maxArchivos} aria-invalid={invalido("maxArchivos")} onChange={(e) => setMaxArchivos(e.target.value)} />
                    <FieldDescription>De 1 a {MAX_ADJUNTOS_RESPUESTA} por respuesta.</FieldDescription>
                  </Field>
                </div>
              </div>
            )}
          </FieldSet>
        </>
      ) : tipo === "verdadero_falso" ? (
        <FieldSet aria-describedby={descrito("verdadera")}>
          <FieldLegend variant="label">La afirmación es…</FieldLegend>
          <div className="flex flex-wrap gap-4">
            {([true, false] as const).map((v) => (
              <label key={String(v)} className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${idBase}-vf`} checked={verdadera === v} onChange={() => setVerdadera(v)} className="size-4 accent-primary" />
                {v ? "Verdadera" : "Falsa"}
              </label>
            ))}
          </div>
        </FieldSet>
      ) : (
        <FieldSet aria-describedby={`${idBase}-opciones-ayuda ${descrito("opciones") ?? ""}`.trim()}>
          <FieldLegend variant="label">{tipo === "seleccion_unica" ? "Opciones (marca la única correcta)" : "Opciones (marca todas las correctas)"}</FieldLegend>
          <p id={`${idBase}-opciones-ayuda`} className="-mt-1 text-xs text-muted-foreground">
            De {MIN_OPCIONES} a {MAX_OPCIONES} opciones, sin repetir. {tipo === "seleccion_multiple" ? "Cuenta como acierto solo si el estudiante marca exactamente las correctas." : ""}
          </p>
          <ol className="flex flex-col gap-2">
            {opciones.map((o, i) => (
              <li key={o.uid} className="flex min-w-0 items-center gap-2">
                <input
                  type={tipo === "seleccion_unica" ? "radio" : "checkbox"}
                  name={`${idBase}-correcta`}
                  checked={o.correcta}
                  aria-label={`La opción ${i + 1} es correcta`}
                  onChange={(e) => marcar(o.uid, tipo === "seleccion_unica" ? true : e.target.checked)}
                  className="size-4 shrink-0 accent-primary"
                />
                <Input value={o.texto} maxLength={MAX_TEXTO_OPCION} aria-label={`Texto de la opción ${i + 1}`} aria-invalid={invalido("opciones")} onChange={(e) => setOpciones((os) => os.map((x) => (x.uid === o.uid ? { ...x, texto: e.target.value } : x)))} />
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Quitar la opción ${i + 1}`} disabled={opciones.length <= MIN_OPCIONES} onClick={() => setOpciones((os) => os.filter((x) => x.uid !== o.uid))}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ol>
          <Button type="button" variant="outline" size="sm" className="self-start" disabled={opciones.length >= MAX_OPCIONES} onClick={() => setOpciones((os) => [...os, nuevaOpcion()])}>
            <Plus data-icon="inline-start" />
            Añadir opción
          </Button>
        </FieldSet>
      )}

      {edita && <CampoMotivo id={`${idBase}-pregunta`} valor={motivo} setValor={setMotivo} obligatorio={false} />}
      <ErrorFormulario id={idError} mensaje={problema?.mensaje ?? error} />
      <Pie pendiente={pendiente} etiqueta={edita ? "Guardar versión nueva" : "Crear pregunta"} onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ versiones
function DialogoVersiones({ pregunta, onCerrar }: { pregunta: PreguntaApi; onCerrar: (huboCambio?: boolean) => void }) {
  const [estado, setEstado] = useState<{ fase: "cargando" } | { fase: "error"; mensaje: string } | { fase: "listo"; pregunta: PreguntaApi }>({ fase: "cargando" })
  useEffect(() => {
    let vigente = true
    cargarPreguntaAction(pregunta.id)
      .then((r) => vigente && setEstado(r.ok ? { fase: "listo", pregunta: r.pregunta } : { fase: "error", mensaje: r.mensaje }))
      .catch(() => vigente && setEstado({ fase: "error", mensaje: "No se pudo conectar con el servidor. Inténtalo de nuevo." }))
    return () => {
      vigente = false
    }
  }, [pregunta.id])
  const versiones = estado.fase === "listo" ? (estado.pregunta.versiones ?? []) : []
  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Versiones de la pregunta</DialogTitle>
        <DialogDescription>Cada edición crea una versión nueva; las anteriores se conservan tal como se usaron en las evaluaciones.</DialogDescription>
      </DialogHeader>
      <div role="status" aria-live="polite">
        {estado.fase === "cargando" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Cargando las versiones…
          </p>
        )}
      </div>
      {estado.fase === "error" && <ErrorFormulario id="versiones-error" mensaje={estado.mensaje} />}
      <ol className="flex flex-col gap-3">
        {versiones.map((v) => (
          <li key={v.numero} className="flex min-w-0 flex-col gap-1.5 rounded-md border p-3">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              Versión {v.numero}
              {estado.fase === "listo" && v.numero === estado.pregunta.versionActual && <ToneBadge tone="success">Actual</ToneBadge>}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {v.autor} · {v.creadoEn.texto}
            </p>
            {v.motivo && <p className="text-xs break-words">Motivo: {v.motivo}</p>}
            <TextoLargo>{v.enunciado}</TextoLargo>
            {estado.fase === "listo" && esAbierta(estado.pregunta.tipo) ? (
              <DatosAbierta adjuntos={v.adjuntos} respuestaModelo={v.respuestaModelo} />
            ) : (
              <ul aria-label={`Opciones de la versión ${v.numero}`} className="flex flex-col gap-0.5 text-xs">
                {v.opciones.map((o) => (
                  <li key={o.id} className="break-words">
                    {o.correcta ? "✓ " : "· "}
                    {o.texto}
                    {o.correcta ? " (correcta)" : ""}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onCerrar(false)}>
          Cerrar
        </Button>
      </DialogFooter>
    </div>
  )
}

// ------------------------------------------------------------------ archivar
function DialogoArchivar({ pregunta, onCerrar }: { pregunta: PreguntaApi; onCerrar: (huboCambio?: boolean) => void }) {
  const { error, pendiente, ejecutar } = useAccionEvaluacion(onCerrar)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        ejecutar(() => archivarPreguntaAction(pregunta.id), "Pregunta archivada")
      }}
    >
      <DialogHeader>
        <DialogTitle>Archivar la pregunta</DialogTitle>
        <DialogDescription>
          La pregunta deja de ofrecerse al armar evaluaciones y ya no se edita ni se copia. Las evaluaciones que ya la usan la conservan, con sus intentos.
          {pregunta.enEvaluaciones > 0 ? ` Hoy se usa en ${pregunta.enEvaluaciones} ${pregunta.enEvaluaciones === 1 ? "evaluación" : "evaluaciones"}.` : ""}
        </DialogDescription>
      </DialogHeader>
      <TextoLargo className="line-clamp-3 rounded-md border p-2">{pregunta.enunciado}</TextoLargo>
      <ErrorFormulario id="archivar-error" mensaje={error} />
      <Pie pendiente={pendiente} etiqueta="Archivar pregunta" destructivo onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ temas
function DialogoTema({ asignaturaId, tema, onCerrar }: { asignaturaId: string; tema?: TemaApi; onCerrar: (huboCambio?: boolean) => void }) {
  const [nombre, setNombre] = useState(tema?.nombre ?? "")
  const { error, pendiente, ejecutar } = useAccionEvaluacion(onCerrar)
  const vacio = nombre.trim().length === 0
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!vacio) ejecutar(() => (tema ? editarTemaAction(tema.id, nombre) : crearTemaAction(asignaturaId, nombre)), tema ? "Tema renombrado" : "Tema creado")
      }}
    >
      <DialogHeader>
        <DialogTitle>{tema ? "Renombrar el tema" : "Nuevo tema"}</DialogTitle>
        <DialogDescription>Los temas ordenan el banco de la asignatura. No puede haber dos con el mismo nombre (sin distinguir mayúsculas).</DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="tema-nombre">Nombre del tema</FieldLabel>
        <Input id="tema-nombre" value={nombre} maxLength={MAX_TEMA} required aria-invalid={error ? true : undefined} aria-describedby={error ? "tema-error" : undefined} onChange={(e) => setNombre(e.target.value)} />
      </Field>
      <ErrorFormulario id="tema-error" mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={vacio} etiqueta={tema ? "Guardar" : "Crear tema"} onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ copiar de otra asignatura (D-185)
function DialogoCopiar({ destinoId, otras, onCerrar }: { destinoId: string; otras: AsignaturaOrigen[]; onCerrar: (huboCambio?: boolean) => void }) {
  const router = useRouter()
  const [origenId, setOrigenId] = useState("")
  const [estado, setEstado] = useState<{ fase: "vacio" } | { fase: "cargando" } | { fase: "error"; mensaje: string } | { fase: "listo"; preguntas: PreguntaApi[] }>({ fase: "vacio" })
  const [elegidas, setElegidas] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()

  function elegirOrigen(id: string) {
    setOrigenId(id)
    setElegidas(new Set())
    setError(null)
    if (!id) return setEstado({ fase: "vacio" })
    setEstado({ fase: "cargando" })
    cargarBancoAction(id)
      .then((r) => setEstado(r.ok ? { fase: "listo", preguntas: r.banco.preguntas.filter((p) => !p.archivada) } : { fase: "error", mensaje: r.mensaje }))
      .catch(() => setEstado({ fase: "error", mensaje: "No se pudo conectar con el servidor. Inténtalo de nuevo." }))
  }

  function alternar(id: string, marcada: boolean) {
    setElegidas((s) => {
      const n = new Set(s)
      if (marcada) n.add(id)
      else n.delete(id)
      return n
    })
  }

  function copiar(e: React.FormEvent) {
    e.preventDefault()
    if (elegidas.size === 0) return setError("Elige al menos una pregunta.")
    setError(null)
    empezar(async () => {
      try {
        const r = await copiarPreguntasAction(destinoId, [...elegidas])
        if (!r.ok) {
          setError(r.mensaje)
          toast.error("No se completó la operación", { description: r.mensaje })
          return
        }
        toast.success(`${r.copiadas ?? elegidas.size} ${(r.copiadas ?? elegidas.size) === 1 ? "pregunta copiada" : "preguntas copiadas"}`)
        onCerrar(true)
        router.refresh()
      } catch {
        setError("No se pudo conectar con el servidor. Inténtalo de nuevo.")
      }
    })
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={copiar} noValidate>
      <DialogHeader>
        <DialogTitle>Copiar preguntas de otra asignatura</DialogTitle>
        <DialogDescription>Se copia la última versión de cada pregunta como una pregunta nueva de este banco; el tema se busca por nombre y, si no existe, se crea. Solo puedes copiar de asignaturas que tienes asignadas.</DialogDescription>
      </DialogHeader>
      <CampoSelect id="copiar-origen" etiqueta="Asignatura de origen" items={otras.map((o) => ({ value: o.id, label: `${o.nombre} · ${o.curso}` }))} valor={origenId} setValor={elegirOrigen} placeholder="Elige la asignatura" />
      <div role="status" aria-live="polite">
        {estado.fase === "cargando" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Cargando el banco…
          </p>
        )}
      </div>
      {estado.fase === "error" && <ErrorFormulario id="copiar-error-carga" mensaje={estado.mensaje} />}
      {estado.fase === "listo" &&
        (estado.preguntas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Esa asignatura no tiene preguntas para copiar.</p>
        ) : (
          <FieldSet>
            <FieldLegend variant="label">Preguntas ({elegidas.size} elegidas)</FieldLegend>
            <ul className="flex max-h-72 flex-col divide-y overflow-y-auto rounded-md border">
              {estado.preguntas.map((p) => (
                <li key={p.id} className="flex items-start gap-2 p-2">
                  <input id={`copiar-${p.id}`} type="checkbox" checked={elegidas.has(p.id)} onChange={(e) => alternar(p.id, e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" />
                  <label htmlFor={`copiar-${p.id}`} className="flex min-w-0 flex-col gap-0.5 text-sm break-words">
                    <span className="line-clamp-2">{p.enunciado}</span>
                    <span className="text-xs text-muted-foreground">
                      {etiquetaTipo[p.tipo]}
                      {p.tema ? ` · ${p.tema.nombre}` : ""}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </FieldSet>
        ))}
      <ErrorFormulario id="copiar-error" mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={elegidas.size === 0} etiqueta="Copiar al banco" onVolver={() => onCerrar(false)} />
    </form>
  )
}
