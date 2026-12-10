"use client"

import { ZONA_HORARIA, LOCALE } from "@/lib/config/region"
import { useEffect, useMemo, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Check, Download, Inbox, Loader2, Search, ShieldCheck, Undo2, UserX, X } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ArchivoEliminado } from "@/components/postulaciones/archivo-eliminado"
import { ToneBadge } from "@/components/status/status-badge"
import { coincide } from "@/components/institucional/comun"
import { formatDate } from "@/lib/format"
import {
  noAdmitirPostulacionAction,
  obtenerPostulacionAction,
  revisarDocumentoAction,
  solicitarCorreccionAction,
  validarPostulacionAction,
  type ResultadoPostulacion,
} from "@/lib/postulaciones/actions"
import { datosEnviadosAnonimizados, TEXTO_DATOS_ANONIMIZADOS, TEXTO_PERSONA_ANONIMIZADA } from "@/lib/retencion/tipos"
import {
  datosPersonalesEnviados,
  etiquetaEstadoDocumento,
  etiquetaEstadoPostulacion,
  tamanoLegible,
  tonoEstadoDocumento,
  tonoEstadoPostulacion,
  urlDescarga,
  type DocumentoPostulacionApi,
  type EstadoPostulacionApi,
  type PostulacionApi,
  type PostulacionResumenApi,
} from "@/lib/postulaciones/tipos"

const fechaHora = new Intl.DateTimeFormat(LOCALE, {
  timeZone: ZONA_HORARIA,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})

const ESTADOS_REVISION: EstadoPostulacionApi[] = ["recibida", "en_revision", "pendiente_correccion", "validada", "no_admitida"]
const ETIQUETA_FILTRO: Record<string, string> = {
  todos: "Todas",
  recibida: "Recibidas",
  en_revision: "En revisión",
  pendiente_correccion: "Corrección",
  validada: "Validadas",
  no_admitida: "No admitidas",
}
const estadosFiltro = ["todos", ...ESTADOS_REVISION]

/** Revisión de postulaciones (§6.5): el coordinador ve solo las de sus programas. */
export function PostulacionesRevision({ postulaciones }: { postulaciones: PostulacionResumenApi[] }) {
  const [busqueda, setBusqueda] = useState("")
  const [estado, setEstado] = useState("todos")
  const [convocatoria, setConvocatoria] = useState("todas")
  const [abiertaId, setAbiertaId] = useState<string | null>(null)

  const convocatorias = useMemo(() => {
    const vistas = new Map<string, string>()
    for (const p of postulaciones) vistas.set(p.convocatoria.id, p.convocatoria.nombre)
    return [{ label: "Todas las convocatorias", value: "todas" }, ...[...vistas].map(([value, label]) => ({ label, value }))]
  }, [postulaciones])

  const conteos = useMemo(() => {
    const c: Record<string, number> = { todos: 0 }
    for (const p of postulaciones) {
      if (convocatoria !== "todas" && p.convocatoria.id !== convocatoria) continue
      c.todos += 1
      c[p.estado] = (c[p.estado] ?? 0) + 1
    }
    return c
  }, [postulaciones, convocatoria])

  const filas = useMemo(
    () =>
      postulaciones.filter(
        (p) =>
          (estado === "todos" || p.estado === estado) &&
          (convocatoria === "todas" || p.convocatoria.id === convocatoria) &&
          coincide(busqueda, p.postulante.nombres, p.postulante.apellidos, p.postulante.correo, p.postulante.identificacion),
      ),
    [postulaciones, busqueda, estado, convocatoria],
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:flex-wrap xl:items-center">
        <InputGroup className="xl:max-w-xs">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Nombre, correo o identificación"
            aria-label="Buscar postulaciones"
          />
        </InputGroup>
        <div className="order-last max-w-full overflow-x-auto rounded-full xl:w-full">
          <ToggleGroup aria-label="Filtrar por estado" value={[estado]} onValueChange={(v) => setEstado(v[0] ?? "todos")}>
            {estadosFiltro.map((e) => (
              <ToggleGroupItem key={e} value={e} className="px-3.5">
                {ETIQUETA_FILTRO[e]}
                <span className="ml-1.5 tabular-nums opacity-70">{conteos[e] ?? 0}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        {convocatorias.length > 2 && (
          <Select items={convocatorias} value={convocatoria} onValueChange={(v) => setConvocatoria((v as string) ?? "todas")}>
            <SelectTrigger className="w-full xl:w-80" aria-label="Filtrar por convocatoria">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {convocatorias.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
      </div>

      <Card className="py-0">
        {filas.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Inbox />
              </EmptyMedia>
              <EmptyTitle>{postulaciones.length ? "No hay postulaciones con estos filtros" : "Todavía no hay postulaciones enviadas"}</EmptyTitle>
              <EmptyDescription>Aquí aparecen las postulaciones cuando el postulante las envía. Los borradores no se muestran.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
          <ul aria-label="Postulaciones" className="flex flex-col divide-y divide-border/60 md:hidden">
            {filas.map((p) => (
              <li key={p.id}>
                <button type="button" className="flex w-full min-w-0 flex-col gap-1.5 px-4 py-3 text-left" onClick={() => setAbiertaId(p.id)}>
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 font-medium break-words">
                      {p.postulante.nombres} {p.postulante.apellidos}
                    </span>
                    <ToneBadge tone={tonoEstadoPostulacion[p.estado]}>{etiquetaEstadoPostulacion[p.estado]}</ToneBadge>
                  </span>
                  <span className="text-sm break-words text-muted-foreground">
                    {p.convocatoria.nombre} · {p.convocatoria.programa.codigo}
                  </span>
                  <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                    <span>Enviada: {p.enviadaEn ? fechaHora.format(new Date(p.enviadaEn)).split(",")[0] : "—"}</span>
                    <span className="font-medium text-foreground">Revisar</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Table className="hidden md:table">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Postulante</TableHead>
                <TableHead>Convocatoria</TableHead>
                <TableHead>Enviada</TableHead>
                <TableHead>Documentos obligatorios</TableHead>
                <TableHead className="pr-4">Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((p) => (
                <TableRow key={p.id} className="cursor-pointer" onClick={() => setAbiertaId(p.id)}>
                  <TableCell className="pl-4">
                    <button type="button" className="flex min-w-0 flex-col text-left" onClick={() => setAbiertaId(p.id)}>
                      <span className="font-medium">
                        {p.postulante.nombres} {p.postulante.apellidos}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {p.postulante.identificacion} · {p.postulante.correo}
                      </span>
                    </button>
                  </TableCell>
                  <TableCell className="min-w-56 max-w-[26rem] whitespace-normal">
                    <div className="flex min-w-0 flex-col">
                      <span className="text-sm">{p.convocatoria.nombre}</span>
                      <span className="text-xs text-muted-foreground">{p.convocatoria.programa.codigo}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground tabular-nums">
                    {p.enviadaEn ? fechaHora.format(new Date(p.enviadaEn)).split(",")[0] : "—"}
                  </TableCell>
                  <TableCell className="text-sm cifras whitespace-nowrap">
                    {p.documentos.aprobados} de {p.documentos.obligatorios} aprobados
                    {p.documentos.rechazados > 0 && <span className="block text-xs text-destructive">{p.documentos.rechazados} rechazado(s)</span>}
                  </TableCell>
                  <TableCell className="pr-4">
                    <ToneBadge tone={tonoEstadoPostulacion[p.estado]}>{etiquetaEstadoPostulacion[p.estado]}</ToneBadge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">
        Mostrando {filas.length} de {postulaciones.length} postulaciones. Al vencer la revisión adicional tras el cierre, las pendientes pasan solas a
        «No admitida» (D-034).
      </p>

      <Sheet open={abiertaId !== null} onOpenChange={(o) => !o && setAbiertaId(null)}>
        <SheetContent className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">{abiertaId && <Panel key={abiertaId} id={abiertaId} />}</SheetContent>
      </Sheet>
    </div>
  )
}

function Panel({ id }: { id: string }) {
  const router = useRouter()
  const [p, setP] = useState<PostulacionApi | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendiente, startTransition] = useTransition()
  const [correccion, setCorreccion] = useState<string[]>([])
  const [motivo, setMotivo] = useState("")
  const [modo, setModo] = useState<"correccion" | "no-admitir" | null>(null)

  useEffect(() => {
    let vigente = true
    obtenerPostulacionAction(id).then((r) => {
      if (!vigente) return
      if (r.ok) setP(r.postulacion)
      else setError(r.mensaje)
    })
    return () => {
      vigente = false
    }
  }, [id])

  function correr(accion: () => Promise<ResultadoPostulacion>, exito: string, despues?: () => void) {
    startTransition(async () => {
      const r = await accion()
      if (r.ok) {
        setP(r.postulacion)
        toast.success(exito)
        despues?.()
        router.refresh()
      } else toast.error("No se completó la operación", { description: r.mensaje })
    })
  }

  if (error) {
    return (
      <div className="p-4">
        <SheetTitle className="sr-only">Postulación</SheetTitle>
        <Alert variant="destructive">
          <AlertTitle>No se pudo abrir la postulación</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      </div>
    )
  }
  if (!p) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy="true">
        <SheetTitle className="sr-only">Cargando postulación</SheetTitle>
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-32 w-full" />
      </div>
    )
  }

  const revisable = p.estado === "recibida" || p.estado === "en_revision"
  // Las validadas se deciden en Admisiones (D-056): el backend rechaza «No admitir» con `usar-admisiones`.
  const decidible = revisable || p.estado === "pendiente_correccion"
  const listosParaValidar = p.documentos.every((d) => !d.requisito.obligatorio || d.estado === "aprobado")
  const datos = datosPersonalesEnviados(p.datosEnviados)
  const anonimizada = datosEnviadosAnonimizados(p.datosEnviados)
  const conArchivos = p.documentos.filter((d) => d.documentoId && d.archivos.length > 0)

  return (
    <>
      <SheetHeader className="border-b">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle>
            {p.postulante.nombres} {p.postulante.apellidos}
          </SheetTitle>
          <ToneBadge tone={tonoEstadoPostulacion[p.estado]}>{etiquetaEstadoPostulacion[p.estado]}</ToneBadge>
        </div>
        <SheetDescription>
          {p.convocatoria.nombre} · {p.convocatoria.programa.codigo}
          {p.enviadaEn ? ` · enviada el ${fechaHora.format(new Date(p.enviadaEn))}` : ""}
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-6 p-4">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Dato etiqueta="Identificación">{datos?.numeroIdentificacion ?? p.postulante.identificacion}</Dato>
          <Dato etiqueta="Correo">{datos?.correo ?? p.postulante.correo}</Dato>
          <Dato etiqueta="Teléfono">{datos?.telefono ?? p.postulante.telefono}</Dato>
          {datos?.fechaNacimiento && <Dato etiqueta="Fecha de nacimiento">{formatDate(datos.fechaNacimiento)}</Dato>}
        </dl>
        {anonimizada && (
          <p role="note" className="rounded-xl bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
            {TEXTO_DATOS_ANONIMIZADOS}. {TEXTO_PERSONA_ANONIMIZADA}.
          </p>
        )}

        {p.estado === "pendiente_correccion" && p.motivoCorreccion && (
          <Alert>
            <Undo2 />
            <AlertTitle>Esperando la corrección del postulante</AlertTitle>
            <AlertDescription>{p.motivoCorreccion}</AlertDescription>
          </Alert>
        )}

        <section aria-labelledby="titulo-revision" className="flex flex-col gap-3">
          <h3 id="titulo-revision" className="font-medium">
            Documentos
          </h3>
          <ul className="flex flex-col divide-y rounded-tarjeta esmerilado">
            {p.documentos.map((d) => (
              <DocumentoRevision
                key={d.requisito.id}
                postulacionId={p.id}
                d={d}
                revisable={revisable}
                ocupado={pendiente}
                onRevisar={(resultado, obs) =>
                  correr(
                    () => revisarDocumentoAction(p.id, d.documentoId!, resultado, obs),
                    resultado === "aprobado" ? "Documento aprobado" : "Documento rechazado",
                  )
                }
              />
            ))}
          </ul>
        </section>

        {p.estado === "validada" && (
          <Alert>
            <ShieldCheck />
            <AlertTitle>Validada</AlertTitle>
            <AlertDescription>
              <p>
                La decisión de admisión se toma en{" "}
                <Link className="underline underline-offset-4" href={`/admisiones?convocatoria=${encodeURIComponent(p.convocatoria.id)}`}>
                  Admisiones
                </Link>
                .
              </p>
            </AlertDescription>
          </Alert>
        )}

        {decidible && (
          <section className="flex flex-col gap-3">
            <Separator />
            <div className="flex flex-wrap gap-2">
              {revisable && (
                <Button disabled={pendiente || !listosParaValidar} onClick={() => correr(() => validarPostulacionAction(p.id), "Postulación validada")}>
                  <ShieldCheck data-icon="inline-start" />
                  Validar postulación
                </Button>
              )}
              {revisable && (
                <Button
                  variant="outline"
                  disabled={pendiente || conArchivos.length === 0}
                  onClick={() => {
                    setModo("correccion")
                    setMotivo("")
                    setCorreccion(p.documentos.filter((d) => d.estado === "rechazado" && d.documentoId).map((d) => d.documentoId!))
                  }}
                >
                  <Undo2 data-icon="inline-start" />
                  Pedir corrección
                </Button>
              )}
              <Button
                variant="ghost"
                className="text-destructive"
                disabled={pendiente}
                onClick={() => {
                  setModo("no-admitir")
                  setMotivo("")
                }}
              >
                <UserX data-icon="inline-start" />
                No admitir
              </Button>
              {pendiente && <Loader2 className="size-4 animate-spin self-center text-muted-foreground" aria-label="Guardando" />}
            </div>
            {revisable && !listosParaValidar && (
              <p className="text-xs text-muted-foreground">Para validar, aprueba todos los documentos obligatorios (D-051).</p>
            )}

            {modo === "correccion" && (
              <div className="flex flex-col gap-3 rounded-tarjeta esmerilado p-3">
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1 text-sm font-medium">Documentos que puede corregir</legend>
                  {conArchivos.map((d) => (
                    <label key={d.documentoId} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={correccion.includes(d.documentoId!)}
                        onCheckedChange={(v) => setCorreccion((c) => (v ? [...c, d.documentoId!] : c.filter((x) => x !== d.documentoId)))}
                      />
                      {d.requisito.nombre}
                    </label>
                  ))}
                </fieldset>
                <Field>
                  <FieldLabel htmlFor="motivo-correccion">Qué debe corregir</FieldLabel>
                  <Textarea id="motivo-correccion" value={motivo} maxLength={1000} onChange={(e) => setMotivo(e.target.value)} />
                  <FieldDescription>El postulante lo verá en su postulación. Solo podrá cambiar los documentos marcados.</FieldDescription>
                </Field>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={pendiente || correccion.length === 0 || motivo.trim().length < 3}
                    onClick={() => correr(() => solicitarCorreccionAction(p.id, correccion, motivo), "Corrección solicitada", () => setModo(null))}
                  >
                    Pedir corrección
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setModo(null)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            )}

            {modo === "no-admitir" && (
              <div className="flex flex-col gap-3 rounded-tarjeta border border-destructive/30 p-3">
                <Field>
                  <FieldLabel htmlFor="motivo-no-admitir">Motivo</FieldLabel>
                  <Textarea id="motivo-no-admitir" value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} />
                  <FieldDescription>Queda en el historial y en la auditoría. También sirve cuando el postulante pide no continuar (D-030).</FieldDescription>
                </Field>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={pendiente || motivo.trim().length < 3}
                    onClick={() => correr(() => noAdmitirPostulacionAction(p.id, motivo), "Postulación no admitida", () => setModo(null))}
                  >
                    No admitir
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setModo(null)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            )}
          </section>
        )}

        <section aria-labelledby="titulo-historial" className="flex flex-col gap-2">
          <h3 id="titulo-historial" className="font-medium">
            Historial
          </h3>
          <ol className="flex flex-col gap-1 border-l pl-4 text-sm">
            {p.historial.map((h, i) => (
              <li key={i}>
                <span className="tabular-nums text-muted-foreground">{fechaHora.format(new Date(h.creadoEn))}</span> ·{" "}
                {etiquetaEstadoPostulacion[h.estadoNuevo]} · {h.actor ?? "Sistema"}
                {h.motivo ? ` — ${h.motivo}` : ""}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  )
}

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="truncate">{children}</dd>
    </div>
  )
}

function DocumentoRevision({
  postulacionId,
  d,
  revisable,
  ocupado,
  onRevisar,
}: {
  postulacionId: string
  d: DocumentoPostulacionApi
  revisable: boolean
  ocupado: boolean
  onRevisar: (resultado: "aprobado" | "rechazado", observacion: string) => void
}) {
  const [rechazando, setRechazando] = useState(false)
  const [observacion, setObservacion] = useState("")
  const idObs = `obs-${d.requisito.id}`

  return (
    <li className="flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{d.requisito.nombre}</span>
          <Badge variant="outline">{d.requisito.obligatorio ? "Obligatorio" : "Opcional"}</Badge>
          {d.enCorreccion && <ToneBadge tone="warning">En corrección</ToneBadge>}
        </div>
        {d.estado ? (
          <ToneBadge tone={tonoEstadoDocumento[d.estado]}>{etiquetaEstadoDocumento[d.estado]}</ToneBadge>
        ) : (
          <span className="text-xs text-muted-foreground">No presentado</span>
        )}
      </div>

      {d.archivos.map((a) =>
        a.eliminadoEn ? (
          <ArchivoEliminado key={a.id} eliminadoEn={a.eliminadoEn} className="rounded-xl bg-muted/40 px-3 py-2" />
        ) : (
        <a
          key={a.id}
          href={urlDescarga(postulacionId, a.id)}
          className="flex items-center gap-2 rounded-xl bg-muted/40 px-3 py-2 text-sm underline-offset-4 hover:underline"
        >
          <Download className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">{a.nombre}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{tamanoLegible(a.tamano)}</span>
        </a>
        ),
      )}

      {d.ultimaRevision && (
        <p className="text-xs text-muted-foreground">
          {etiquetaEstadoDocumento[d.ultimaRevision.resultado]} por {d.ultimaRevision.revisor} el {fechaHora.format(new Date(d.ultimaRevision.creadoEn))}
          {d.ultimaRevision.observacion ? ` — ${d.ultimaRevision.observacion}` : ""}
        </p>
      )}

      {revisable && d.documentoId && d.archivos.length > 0 && !rechazando && (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={ocupado || d.estado === "aprobado"} onClick={() => onRevisar("aprobado", "")}>
            <Check data-icon="inline-start" />
            Aprobar
          </Button>
          <Button size="sm" variant="ghost" className="text-destructive" disabled={ocupado} onClick={() => setRechazando(true)}>
            <X data-icon="inline-start" />
            Rechazar
          </Button>
        </div>
      )}
      {rechazando && (
        <div className="flex flex-col gap-2">
          <label htmlFor={idObs} className="text-sm font-medium">
            Por qué se rechaza
          </label>
          <Textarea id={idObs} value={observacion} maxLength={1000} onChange={(e) => setObservacion(e.target.value)} />
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="destructive"
              disabled={ocupado || !observacion.trim()}
              onClick={() => {
                onRevisar("rechazado", observacion)
                setRechazando(false)
                setObservacion("")
              }}
            >
              Rechazar documento
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRechazando(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}
