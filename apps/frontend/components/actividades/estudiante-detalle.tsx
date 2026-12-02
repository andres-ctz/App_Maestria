"use client"

import { useState } from "react"
import { Ban, CalendarDays, Check, Download, FileUp, Info, Users, X } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { DisponibilidadBadge, EstadoEntregaBadge, ListaArchivos, ListaPersonas, TextoLargo, useDialogos } from "@/components/actividades/comunes"
import { DialogoEntregaIntento } from "@/components/actividades/dialogo-entrega"
import { IntentosLista } from "@/components/actividades/intentos"
import { etiquetaModalidad, textoIntentos, textoMotivoSinEntrega, textoRestantes, textoVencimiento, urlDescargaAdjunto, type ActividadEstudianteApi, type IntentoApi } from "@/lib/actividades/tipos"

/** Una actividad vista por el estudiante: instrucciones, adjuntos vigentes, sus intentos y el envío de un nuevo intento. */
/** `ahoraIso` lo fija el servidor: así el servidor y el navegador muestran los mismos «días que faltan». */
export function MiActividadDetalle({ actividad: a, ahoraIso }: { actividad: ActividadEstudianteApi; ahoraIso: string }) {
  const dlg = useDialogos<"entregar">()
  const [ocupado, setOcupado] = useState(false)
  const [enviado, setEnviado] = useState<IntentoApi | null>(null)
  const motivo = textoMotivoSinEntrega(a.motivoSinEntrega)
  const ahora = new Date(ahoraIso)

  return (
    <article aria-labelledby="titulo-actividad" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="titulo-actividad" ref={dlg.encabezado} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance break-words outline-none">
            {a.titulo}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="break-words">
              {a.asignatura.nombre} · {a.curso.nombre}
            </span>
            <EstadoCursoBadge estado={a.curso.estado} etiqueta={a.curso.estadoEtiqueta} />
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <EstadoEntregaBadge estado={a.estado} />
            <DisponibilidadBadge disponibilidad={a.disponibilidad} />
            <ToneBadge tone={a.modalidad === "grupal" ? "info" : "neutral"}>{etiquetaModalidad[a.modalidad]}</ToneBadge>
          </div>
        </div>
        {a.puedeEntregar && (
          <Button onClick={dlg.abrir("entregar")}>
            <FileUp data-icon="inline-start" />
            {a.intentosUsados === 0 ? "Entregar" : "Enviar otro intento"}
          </Button>
        )}
      </div>

      {/* Región viva siempre presente: anuncia el resultado del envío cuando aparece. */}
      <div role="status" aria-live="polite" aria-atomic="true">
        {enviado && (
          <Alert role="none">
            <Check />
            <AlertTitle>Intento {enviado.numero} enviado</AlertTitle>
            <AlertDescription className="flex flex-col gap-2">
              <span className="tabular-nums">Se recibió el {enviado.enviadoEn.texto} (hora de Ecuador) con {enviado.archivos.length} {enviado.archivos.length === 1 ? "archivo" : "archivos"}.</span>
              <Button size="sm" variant="ghost" className="self-start" onClick={() => setEnviado(null)}>
                <X data-icon="inline-start" />
                Cerrar aviso
              </Button>
            </AlertDescription>
          </Alert>
        )}
      </div>

      {a.curso.soloLectura && (
        <Alert role="note">
          <Ban />
          <AlertTitle>Solo consulta</AlertTitle>
          <AlertDescription>Con el curso en estado «{a.curso.estadoEtiqueta}» solo puedes consultar la actividad y tus entregas.</AlertDescription>
        </Alert>
      )}
      {a.avisos.map((aviso) => (
        <Alert key={aviso} role="note">
          <Info />
          <AlertDescription>{aviso}</AlertDescription>
        </Alert>
      ))}
      {a.sinGrupo && (
        <Alert role="note">
          <Users />
          <AlertTitle>No tienes grupo</AlertTitle>
          <AlertDescription>Esta actividad es grupal y todavía no estás en ningún grupo del conjunto «{a.conjunto?.nombre ?? "de la actividad"}». Tu tutor debe asignarte uno antes de que puedas entregar.</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Tu entrega</h2>
          </CardTitle>
          <CardDescription>Las horas son de Ecuador (America/Guayaquil).</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Dato t="Se publicó el" v={a.fechaPublicacion.texto} />
            <Dato t="Vence el" v={a.disponibilidad === "abierta" ? `${a.fechaVencimiento.texto} · ${textoVencimiento(a.fechaVencimiento.iso, ahora)}` : a.fechaVencimiento.texto} />
            <Dato t="Intentos usados" v={textoIntentos(a.intentosUsados, a.intentosMaximos)} />
            <Dato t="Intentos restantes" v={String(a.intentosRestantes)} />
            {a.ultimoEnvio && <Dato t="Último envío" v={a.ultimoEnvio.texto} />}
            {a.actualizadaEn && <Dato t="Actualizada el" v={a.actualizadaEn.texto} />}
          </dl>
          {a.puedeEntregar ? (
            <p className="flex items-center gap-1.5 text-sm">
              <CalendarDays className="size-4 shrink-0" aria-hidden />
              {textoRestantes(a.intentosRestantes)}. Cada envío usa un intento y no se puede editar.
            </p>
          ) : (
            motivo && !a.sinGrupo && <p className="text-sm text-muted-foreground">{motivo}</p>
          )}
        </CardContent>
      </Card>

      {a.modalidad === "grupal" && a.miGrupo && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Tu grupo: {a.miGrupo.nombre}</h2>
            </CardTitle>
            <CardDescription>
              Conjunto «{a.conjunto?.nombre}». {a.miGrupo.totalIntegrantes} {a.miGrupo.totalIntegrantes === 1 ? "integrante" : "integrantes"}. Cualquier integrante entrega por el grupo.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {a.miGrupo.porDebajoDelMinimo && a.miGrupo.capacidadMinima !== null && (
              <p className="text-sm">
                Tu grupo tiene menos integrantes que su mínimo ({a.miGrupo.capacidadMinima}). Puedes entregar igual.
              </p>
            )}
            <ListaPersonas personas={a.miGrupo.integrantes} etiqueta="Integrantes de tu grupo" />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Instrucciones</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {a.descripcion && <TextoLargo>{a.descripcion}</TextoLargo>}
          {a.instrucciones ? <TextoLargo>{a.instrucciones}</TextoLargo> : !a.descripcion && <p className="text-sm text-muted-foreground">La actividad no tiene instrucciones escritas.</p>}
          {a.adjuntos.length > 0 && (
            <div className="flex flex-col gap-1">
              <h3 className="flex items-center gap-1.5 text-sm font-medium">
                <Download className="size-3.5" aria-hidden />
                Material de la actividad
              </h3>
              <ListaArchivos archivos={a.adjuntos} urlDe={(x) => urlDescargaAdjunto(a.id, x.archivoId)} etiqueta="Adjuntos de la actividad" />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Tus intentos ({a.intentos.length})</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <IntentosLista intentos={a.intentos} modalidad={a.modalidad} />
        </CardContent>
      </Card>

      <Dialog open={dlg.abierto} onOpenChange={(o) => !o && !ocupado && dlg.cerrar()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" showCloseButton={!ocupado} finalFocus={dlg.enfocarFinal}>
          {dlg.d === "entregar" && <DialogoEntregaIntento key={dlg.ultimo?.n} actividad={a} onCerrar={dlg.cerrar} onOcupado={setOcupado} onEnviado={setEnviado} />}
        </DialogContent>
      </Dialog>
    </article>
  )
}

function Dato({ t, v }: { t: string; v: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{t}</dt>
      <dd className="text-sm font-medium break-words tabular-nums">{v}</dd>
    </div>
  )
}
