"use client"

import { useId, useState } from "react"
import { ChevronDown, ChevronRight, Plus, RefreshCw, Shuffle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ToneBadge } from "@/components/status/status-badge"
import { CampoSelect, TextoLargo } from "@/components/actividades/comunes"
import { Casilla, TipoBadge } from "@/components/evaluaciones/comunes"
import { filaDeGrupoNuevo, nombreDeGrupo, revisarGrupoNuevo, textoSalen, type DatosGrupoNuevo, type FilaGrupo } from "@/lib/evaluaciones/grupos"
import { type GrupoDeEvaluacionApi, type PreguntaApi, type PreguntaDeGrupoApi, type TemaApi } from "@/lib/evaluaciones/tipos"

/** Grupo al azar en el detalle: resumen siempre visible y su contenido desplegable (aria-expanded). */
export function GrupoDetalle({ grupo, puedeActualizar, onActualizar }: { grupo: GrupoDeEvaluacionApi; puedeActualizar: boolean; onActualizar: (q: PreguntaDeGrupoApi, etiqueta: string) => (ev: React.MouseEvent<HTMLElement>) => void }) {
  const [abierto, setAbierto] = useState(false)
  const idPanel = useId()
  const nombre = nombreDeGrupo(grupo)
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium tabular-nums">{grupo.orden}.</span>
        <ToneBadge tone="info">
          <Shuffle className="size-3" aria-hidden />
          Al azar
        </ToneBadge>
        <span className="min-w-0 text-sm font-medium break-words">{nombre}</span>
        {grupo.obligatoria && <ToneBadge tone="info">Obligatoria</ToneBadge>}
      </div>
      <p className="text-sm tabular-nums">{textoSalen(grupo.cantidad, grupo.preguntas.length, grupo.puntos)}</p>
      {grupo.tema && <p className="text-xs break-words text-muted-foreground">Tema: {grupo.tema.nombre}</p>}
      <Button type="button" variant="outline" size="sm" className="min-h-11 self-start sm:min-h-8" aria-expanded={abierto} aria-controls={idPanel} onClick={() => setAbierto((v) => !v)}>
        {abierto ? <ChevronDown data-icon="inline-start" /> : <ChevronRight data-icon="inline-start" />}
        {abierto ? "Ocultar" : "Ver"} las {grupo.preguntas.length} {grupo.preguntas.length === 1 ? "pregunta" : "preguntas"}
        <span className="sr-only"> de {nombre}</span>
      </Button>
      <div id={idPanel} hidden={!abierto}>
        {abierto && (
          <ul aria-label={`Preguntas de ${nombre}`} className="flex flex-col gap-2">
            {grupo.preguntas.map((q, i) => (
              <li key={q.id} className="flex min-w-0 flex-col gap-1.5 rounded-md border bg-muted/30 p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium tabular-nums">{i + 1}.</span>
                  <TipoBadge tipo={q.tipo} />
                  <ToneBadge tone="neutral">Versión {q.version}</ToneBadge>
                  {q.desactualizada && <ToneBadge tone="warning">Hay una versión más nueva (v{q.versionActualDelBanco})</ToneBadge>}
                  {q.archivada && <ToneBadge tone="warning">Archivada en el banco</ToneBadge>}
                </div>
                <TextoLargo>{q.enunciado}</TextoLargo>
                <ul aria-label={`Opciones de la pregunta ${i + 1} de ${nombre}`} className="flex flex-col gap-0.5 text-xs">
                  {q.opciones.map((o) => (
                    <li key={o.id} className="break-words">
                      {o.correcta ? "✓ " : "· "}
                      {o.texto}
                      {o.correcta ? " (correcta)" : ""}
                    </li>
                  ))}
                </ul>
                {puedeActualizar && q.desactualizada && (
                  <Button type="button" variant="outline" size="sm" className="min-h-11 self-start sm:min-h-8" onClick={onActualizar(q, `La pregunta ${i + 1} de «${nombre}»`)}>
                    <RefreshCw data-icon="inline-start" />
                    Actualizar a la última versión
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}

/**
 * «Añadir grupo al azar» dentro del diálogo de preguntas. No es un `<form>` (iría anidado en el del diálogo): Intro añade el grupo.
 * `ocupadas` son las preguntas que ya están en la lista; no se pueden repetir.
 */
export function FormularioGrupo({ idBase, preguntas, temas, ocupadas, deshabilitado, onAnadir }: { idBase: string; preguntas: PreguntaApi[]; temas: TemaApi[]; ocupadas: Set<string>; deshabilitado: boolean; onAnadir: (f: FilaGrupo) => void }) {
  const [origen, setOrigen] = useState<DatosGrupoNuevo["origen"]>("tema")
  const [temaId, setTemaId] = useState("")
  const [seleccion, setSeleccion] = useState<string[]>([])
  const [cantidad, setCantidad] = useState("1")
  const [puntos, setPuntos] = useState("1")
  const [nombre, setNombre] = useState("")
  const [problemas, setProblemas] = useState<{ campo: string; mensaje: string }[]>([])

  const delTema = preguntas.filter((p) => p.tema?.id === temaId)
  const datos: DatosGrupoNuevo = { origen, temaId, disponiblesDelTema: delTema.length, ocupadasDelTema: delTema.filter((p) => ocupadas.has(p.id)).length, seleccion, cantidad, puntos, nombre }
  const id = (campo: string) => `${idBase}-grupo-${campo}`
  const mensaje = (campo: string) => problemas.find((p) => p.campo === campo)?.mensaje
  const propsCampo = (campo: string) => ({ "aria-invalid": mensaje(campo) ? true : undefined, "aria-describedby": mensaje(campo) ? `${id(campo)}-error` : undefined })
  const error = (campo: string) =>
    mensaje(campo) && (
      <p id={`${id(campo)}-error`} role="alert" className="text-sm text-destructive">
        {mensaje(campo)}
      </p>
    )

  function anadir() {
    if (deshabilitado) return
    const encontrados = revisarGrupoNuevo(datos)
    setProblemas(encontrados)
    if (encontrados.length > 0) {
      // Foco al primer campo con problema.
      const primero = encontrados[0]!.campo
      const destino = primero === "origen" && origen === "tema" && !temaId ? id("tema") : id(primero)
      requestAnimationFrame(() => document.getElementById(destino)?.focus())
      return
    }
    onAnadir(filaDeGrupoNuevo(datos, temas.find((t) => t.id === temaId)?.nombre ?? null))
    setSeleccion([])
    setCantidad("1")
    setPuntos("1")
    setNombre("")
    setProblemas([])
  }
  const alIntro = (ev: React.KeyboardEvent) => {
    if (ev.key === "Enter") {
      ev.preventDefault()
      anadir()
    }
  }
  const libres = preguntas.filter((p) => !ocupadas.has(p.id))

  return (
    <section aria-labelledby={id("titulo")} className="flex flex-col gap-3 rounded-md border p-3">
      <h3 id={id("titulo")} className="flex items-center gap-2 text-sm font-medium">
        <Shuffle className="size-4 shrink-0" aria-hidden />
        Añadir grupo al azar
      </h3>
      <p className="text-xs text-muted-foreground">Cada estudiante recibe una cantidad de preguntas sorteadas entre las del grupo.</p>

      <fieldset id={id("origen")} tabIndex={-1} className="flex flex-col gap-2 outline-none" {...(origen === "tema" ? {} : propsCampo("origen"))}>
        <legend className="mb-1 text-sm font-medium">Origen de las preguntas</legend>
        <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
          <input type="radio" name={id("origen-radio")} checked={origen === "tema"} onChange={() => setOrigen("tema")} className="size-4 accent-primary" />
          Un tema del banco
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
          <input type="radio" name={id("origen-radio")} checked={origen === "preguntas"} onChange={() => setOrigen("preguntas")} className="size-4 accent-primary" />
          Elegir preguntas
        </label>
        {origen === "tema" ? (
          <>
            <CampoSelect id={id("tema-campo")} etiqueta="Tema" items={temas.map((t) => ({ value: t.id, label: t.nombre }))} valor={temaId} setValor={setTemaId} placeholder="Elige un tema" triggerId={id("tema")} {...propsCampo("origen")} />
            {temaId && (
              <p className="text-xs text-muted-foreground" role="status">
                El tema tiene {delTema.length} {delTema.length === 1 ? "pregunta disponible" : "preguntas disponibles"} (las archivadas no cuentan). Al guardar se fija la lista.
              </p>
            )}
          </>
        ) : libres.length === 0 ? (
          <p className="text-sm text-muted-foreground">No quedan preguntas del banco por usar.</p>
        ) : (
          <ul aria-label="Preguntas del grupo" className="flex max-h-48 flex-col divide-y overflow-y-auto rounded-md border">
            {libres.map((q) => (
              <li key={q.id} className="p-2">
                <Casilla
                  id={`${id("p")}-${q.id}`}
                  etiqueta={q.enunciado.length > 120 ? `${q.enunciado.slice(0, 120)}…` : q.enunciado}
                  ayuda={q.tema?.nombre}
                  tactil
                  marcada={seleccion.includes(q.id)}
                  onChange={(v) => setSeleccion((s) => (v ? [...s, q.id] : s.filter((x) => x !== q.id)))}
                />
              </li>
            ))}
          </ul>
        )}
        {origen === "preguntas" && (
          <p className="text-xs text-muted-foreground" role="status">
            {seleccion.length} {seleccion.length === 1 ? "pregunta marcada" : "preguntas marcadas"}
          </p>
        )}
        {error("origen")}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={id("cantidad")}>Cantidad que sale</FieldLabel>
          <Input id={id("cantidad")} inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value)} onKeyDown={alIntro} {...propsCampo("cantidad")} />
          {error("cantidad")}
        </Field>
        <Field>
          <FieldLabel htmlFor={id("puntos")}>Puntos por pregunta</FieldLabel>
          <Input id={id("puntos")} inputMode="decimal" value={puntos} onChange={(e) => setPuntos(e.target.value)} onKeyDown={alIntro} {...propsCampo("puntos")} />
          {error("puntos")}
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={id("nombre")}>Nombre del grupo (opcional)</FieldLabel>
        <Input id={id("nombre")} value={nombre} placeholder="Si lo dejas vacío se llama «Grupo N»" onChange={(e) => setNombre(e.target.value)} onKeyDown={alIntro} {...propsCampo("nombre")} />
        {error("nombre")}
      </Field>
      <p className="text-xs text-muted-foreground">La obligatoriedad del grupo se marca en su fila, una vez añadido.</p>
      <Button type="button" variant="outline" className="min-h-11 self-start sm:min-h-8" disabled={deshabilitado} onClick={anadir}>
        <Plus data-icon="inline-start" />
        Añadir el grupo
      </Button>
    </section>
  )
}
