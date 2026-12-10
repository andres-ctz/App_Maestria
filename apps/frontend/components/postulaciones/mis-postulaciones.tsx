"use client"

import { ZONA_HORARIA, LOCALE, ETIQUETA_ZONA } from "@/lib/config/region"
import Link from "next/link"
import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { AlertCircle, CircleCheck, Download, FileUp, Inbox, Loader2, Send, Trash2, X } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ArchivoEliminado } from "@/components/postulaciones/archivo-eliminado"
import { ToneBadge } from "@/components/status/status-badge"
import { formatDate } from "@/lib/format"
import {
  descartarPostulacionAction,
  enviarPostulacionAction,
  quitarArchivoAction,
  reenviarCorreccionAction,
  type ResultadoPostulacion,
} from "@/lib/postulaciones/actions"
import { subirDocumentoPostulacion } from "@/lib/postulaciones/subida-cliente"
import {
  ACEPTA_ARCHIVOS,
  TAMANO_MAXIMO_MB,
  etiquetaEstadoDocumento,
  etiquetaEstadoPostulacion,
  tamanoLegible,
  tonoEstadoDocumento,
  tonoEstadoPostulacion,
  urlDescarga,
  type DocumentoPostulacionApi,
  type PostulacionApi,
} from "@/lib/postulaciones/tipos"

const fechaHora = new Intl.DateTimeFormat(LOCALE, {
  timeZone: ZONA_HORARIA,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})

/** «Mis postulaciones» (§6.1, §6.4): borrador, carga de documentos, envío y correcciones. */
export function MisPostulaciones({ postulaciones, inicial }: { postulaciones: PostulacionApi[]; inicial?: string }) {
  const [seleccion, setSeleccion] = useState(inicial && postulaciones.some((p) => p.id === inicial) ? inicial : postulaciones[0]?.id)
  const actual = postulaciones.find((p) => p.id === seleccion)

  if (postulaciones.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox />
          </EmptyMedia>
          <EmptyTitle>Todavía no tienes postulaciones</EmptyTitle>
          <EmptyDescription>Elige una convocatoria abierta en el catálogo y pulsa «Postular».</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button render={<Link href="/catalogo" />}>Ver convocatorias</Button>
        </EmptyContent>
      </Empty>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {postulaciones.length > 1 && (
        <ul className="grid gap-3 md:grid-cols-2" aria-label="Tus postulaciones">
          {postulaciones.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setSeleccion(p.id)}
                aria-current={p.id === seleccion}
                className="flex w-full flex-col gap-1 rounded-tarjeta esmerilado p-3 text-left transition-colors hover:bg-muted/50 aria-[current=true]:border-primary aria-[current=true]:bg-primary/5"
              >
                <span className="text-sm font-medium">{p.convocatoria.nombre}</span>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <ToneBadge tone={tonoEstadoPostulacion[p.estado]}>{etiquetaEstadoPostulacion[p.estado]}</ToneBadge>
                  {p.convocatoria.programa.nombre}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* La clave incluye el estado: si cambia fuera de la ficha (p. ej. al aceptar una oferta), se vuelve a montar con los datos nuevos. */}
      {actual && <Detalle key={`${actual.id}:${actual.estado}`} inicial={actual} />}
    </div>
  )
}

function Detalle({ inicial }: { inicial: PostulacionApi }) {
  const router = useRouter()
  const [p, setP] = useState(inicial)
  const [pendiente, startTransition] = useTransition()
  const [confirmar, setConfirmar] = useState<"enviar" | "descartar" | null>(null)

  const editableBorrador = p.estado === "borrador" && p.convocatoria.estado === "abierta"
  const puedeEditar = (d: DocumentoPostulacionApi) => editableBorrador || (p.estado === "pendiente_correccion" && d.enCorreccion)
  const faltan = p.documentos.filter((d) => d.requisito.obligatorio && d.archivos.length === 0)
  const motivoFinal = [...p.historial].reverse().find((h) => h.estadoNuevo === p.estado)?.motivo

  function correr(accion: () => Promise<ResultadoPostulacion>, exito: string) {
    startTransition(async () => {
      const r = await accion()
      if (r.ok) {
        setP(r.postulacion)
        toast.success(exito)
        router.refresh()
      } else toast.error("No se completó la operación", { description: r.mensaje })
    })
  }

  function descartar() {
    startTransition(async () => {
      const r = await descartarPostulacionAction(p.id)
      if (r.ok) {
        toast.success("Borrador descartado")
        router.replace("/postulante/postulaciones")
        router.refresh()
      } else toast.error("No se descartó", { description: r.mensaje })
    })
  }

  return (
    <Card>
      <CardHeader className="border-b">
        <div className="flex flex-wrap items-center gap-2">
          <ToneBadge tone={tonoEstadoPostulacion[p.estado]}>{etiquetaEstadoPostulacion[p.estado]}</ToneBadge>
          <span className="text-xs text-muted-foreground">{p.convocatoria.programa.nombre}</span>
        </div>
        <CardTitle className="text-balance">{p.convocatoria.nombre}</CardTitle>
        <CardDescription>
          {p.enviadaEn
            ? `Enviada el ${fechaHora.format(new Date(p.enviadaEn))}`
            : p.convocatoria.cierrePostulaciones
              ? `Puedes enviarla hasta el ${formatDate(p.convocatoria.cierrePostulaciones)} (${ETIQUETA_ZONA}).`
              : null}
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-5 pt-4">
        <Aviso p={p} faltan={faltan.length} motivoFinal={motivoFinal ?? null} />

        <section aria-labelledby="titulo-docs" className="flex flex-col gap-3">
          <div>
            <h2 id="titulo-docs" className="font-medium">
              Documentos
            </h2>
            <p className="text-sm text-muted-foreground">
              PDF, Word, Excel, JPG, PNG o ZIP, hasta {TAMANO_MAXIMO_MB} MB por archivo. Cada archivo pasa un análisis de seguridad.
            </p>
          </div>
          <ul className="flex flex-col divide-y rounded-tarjeta esmerilado">
            {p.documentos.map((d) => (
              <Requisito
                key={d.requisito.id}
                postulacionId={p.id}
                d={d}
                enviada={p.estado !== "borrador"}
                editable={puedeEditar(d)}
                ocupado={pendiente}
                onSubir={(archivo) => correr(() => subirDocumentoPostulacion(p.id, d.requisito.id, archivo), "Archivo subido")}
                onQuitar={(archivoId) => correr(() => quitarArchivoAction(p.id, archivoId), "Archivo quitado")}
              />
            ))}
          </ul>
        </section>

        {p.historial.length > 1 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Historial de la postulación</summary>
            <ol className="mt-2 flex flex-col gap-1 border-l pl-4">
              {p.historial.map((h, i) => (
                <li key={i}>
                  <span className="tabular-nums text-muted-foreground">{fechaHora.format(new Date(h.creadoEn))}</span> ·{" "}
                  {etiquetaEstadoPostulacion[h.estadoNuevo]}
                  {h.motivo ? ` — ${h.motivo}` : ""}
                </li>
              ))}
            </ol>
          </details>
        )}
      </CardContent>

      {(p.estado === "borrador" || p.estado === "pendiente_correccion") && (
        <CardFooter className="flex flex-wrap gap-2 border-t">
          {editableBorrador && (
            <Button disabled={pendiente || faltan.length > 0} onClick={() => setConfirmar("enviar")}>
              <Send data-icon="inline-start" />
              Enviar postulación
            </Button>
          )}
          {p.estado === "pendiente_correccion" && (
            <Button disabled={pendiente || faltan.length > 0} onClick={() => correr(() => reenviarCorreccionAction(p.id), "Corrección enviada")}>
              <Send data-icon="inline-start" />
              Enviar corrección
            </Button>
          )}
          {p.estado === "borrador" && (
            <Button variant="ghost" className="text-destructive" disabled={pendiente} onClick={() => setConfirmar("descartar")}>
              <Trash2 data-icon="inline-start" />
              Descartar borrador
            </Button>
          )}
          {pendiente && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Guardando" />}
        </CardFooter>
      )}

      <AlertDialog open={confirmar !== null} onOpenChange={(o) => !o && setConfirmar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmar === "enviar" ? "¿Enviar la postulación?" : "¿Descartar el borrador?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmar === "enviar"
                ? "Después de enviarla ya no podrás cambiar los documentos ni retirarla. Solo podrás corregir lo que te pida la coordinación."
                : "Se elimina el borrador. Podrás volver a postular mientras la convocatoria siga abierta."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Volver</AlertDialogCancel>
            <Button
              variant={confirmar === "descartar" ? "destructive" : "default"}
              onClick={() => {
                const que = confirmar
                setConfirmar(null)
                if (que === "enviar") correr(() => enviarPostulacionAction(p.id), "Postulación enviada")
                else descartar()
              }}
            >
              {confirmar === "enviar" ? "Enviar" : "Descartar"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

function Aviso({ p, faltan, motivoFinal }: { p: PostulacionApi; faltan: number; motivoFinal: string | null }) {
  if (p.estado === "borrador") {
    if (p.convocatoria.estado !== "abierta") {
      return (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>El plazo terminó</AlertTitle>
          <AlertDescription>Esta convocatoria ya no recibe postulaciones. El borrador no se envió.</AlertDescription>
        </Alert>
      )
    }
    return (
      <Alert>
        <FileUp />
        <AlertTitle>{faltan > 0 ? `Te faltan ${faltan} documento(s) obligatorio(s)` : "Todo listo para enviar"}</AlertTitle>
        <AlertDescription>Tu postulación está en borrador: solo la verá la coordinación cuando la envíes.</AlertDescription>
      </Alert>
    )
  }
  if (p.estado === "pendiente_correccion") {
    return (
      <Alert className="border-warning/40">
        <AlertCircle />
        <AlertTitle>La coordinación te pide una corrección</AlertTitle>
        <AlertDescription>
          {p.motivoCorreccion} Corrige los documentos marcados y pulsa «Enviar corrección».
        </AlertDescription>
      </Alert>
    )
  }
  if (p.estado === "validada") {
    return (
      <Alert>
        <CircleCheck />
        <AlertTitle>Tus documentos fueron validados</AlertTitle>
        <AlertDescription>Queda pendiente la decisión de admisión.</AlertDescription>
      </Alert>
    )
  }
  if (p.estado === "no_admitida") {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>No admitida</AlertTitle>
        {motivoFinal && <AlertDescription>Motivo: {motivoFinal}</AlertDescription>}
      </Alert>
    )
  }
  return (
    <Alert>
      <CircleCheck />
      <AlertTitle>Postulación enviada</AlertTitle>
      <AlertDescription>La coordinación está revisando tus documentos. Si necesita una corrección, la verás aquí.</AlertDescription>
    </Alert>
  )
}

function Requisito({
  postulacionId,
  d,
  enviada,
  editable,
  ocupado,
  onSubir,
  onQuitar,
}: {
  postulacionId: string
  d: DocumentoPostulacionApi
  enviada: boolean
  editable: boolean
  ocupado: boolean
  onSubir: (archivo: File) => void
  onQuitar: (archivoId: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const idInput = `archivo-${d.requisito.id}`
  const puedeAgregar = editable && (d.requisito.variosArchivos || d.archivos.length === 0)
  const puedeReemplazar = editable && !d.requisito.variosArchivos && d.archivos.length > 0

  return (
    <li className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{d.requisito.nombre}</span>
            <Badge variant="outline">{d.requisito.obligatorio ? "Obligatorio" : "Opcional"}</Badge>
            {d.requisito.variosArchivos && <Badge variant="outline">Varios archivos</Badge>}
            {d.enCorreccion && <ToneBadge tone="warning">Por corregir</ToneBadge>}
          </div>
          {(d.requisito.indicaciones || d.requisito.descripcion) && (
            <p className="text-xs text-muted-foreground">{d.requisito.indicaciones ?? d.requisito.descripcion}</p>
          )}
        </div>
        {enviada && d.estado && <ToneBadge tone={tonoEstadoDocumento[d.estado]}>{etiquetaEstadoDocumento[d.estado]}</ToneBadge>}
      </div>

      {d.ultimaRevision?.resultado === "rechazado" && d.ultimaRevision.observacion && (
        <p className="rounded-xl bg-destructive/8 px-3 py-2 text-sm text-destructive">Observación: {d.ultimaRevision.observacion}</p>
      )}

      {d.archivos.length > 0 && (
        <ul className="flex flex-col gap-1">
          {d.archivos.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2 text-sm">
              {a.eliminadoEn ? (
                <ArchivoEliminado eliminadoEn={a.eliminadoEn} />
              ) : (
              <a href={urlDescarga(postulacionId, a.id)} className="flex min-w-0 items-center gap-2 underline-offset-4 hover:underline">
                <Download className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{a.nombre}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{tamanoLegible(a.tamano)}</span>
              </a>
              )}
              {editable && !a.eliminadoEn && (
                <Button variant="ghost" size="icon-sm" aria-label={`Quitar ${a.nombre}`} disabled={ocupado} onClick={() => onQuitar(a.id)}>
                  <X />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {(puedeAgregar || puedeReemplazar) && (
        <div>
          <label htmlFor={idInput} className="sr-only">
            Archivo para {d.requisito.nombre}
          </label>
          <input
            ref={input}
            id={idInput}
            type="file"
            accept={ACEPTA_ARCHIVOS}
            className="sr-only"
            onChange={(e) => {
              const archivo = e.target.files?.[0]
              if (!archivo) return
              onSubir(archivo)
              e.target.value = ""
            }}
          />
          <Button variant="outline" size="sm" disabled={ocupado} onClick={() => input.current?.click()}>
            <FileUp data-icon="inline-start" />
            {puedeReemplazar ? "Reemplazar archivo" : d.archivos.length ? "Agregar otro archivo" : "Subir archivo"}
          </Button>
        </div>
      )}
    </li>
  )
}
