"use client"

import { useRef, useState } from "react"
import { Ban, ClipboardPlus, Handshake, Info, Mail, Pencil } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { ToneBadge } from "@/components/status/status-badge"
import { DialogoAnular, DialogoCompromiso, DialogoEstado, DialogoRegistro, type OpcionAsignatura } from "@/components/seguimiento/dialogos"
import { SeccionRiesgo } from "@/components/seguimiento/riesgo"
import { NotasProvisionales, SeccionIndicadores } from "@/components/seguimiento/indicadores"
import { ListaCompromisos, ListaRegistros } from "@/components/seguimiento/vistas"
import { enlacesTutor, etiquetaEstadoMatricula, nombreEstudiante, puedeAnularRegistro, puedeCambiarEstado, type CompromisoApi, type DetalleSeguimientoApi, type RegistroApi } from "@/lib/seguimiento/tipos"

type Dialogo = { tipo: "registro" } | { tipo: "compromiso" } | { tipo: "estado"; compromiso: CompromisoApi } | { tipo: "anular"; registro: RegistroApi } | null

/** Detalle del seguimiento de un estudiante para el tutor (§13.1). `usuarioId` es el de la cuenta en el backend. */
export function TutorSeguimientoDetalle({ detalle, usuarioId, asignaturas }: { detalle: DetalleSeguimientoApi; usuarioId: string | null; asignaturas: OpcionAsignatura[] }) {
  const [dialogo, setDialogo] = useState<Dialogo>(null)
  const { matricula: m, registros, compromisos, indicadores, notasProvisionales } = detalle
  const escribe = m.puedeEscribir
  // Tras anular, guardar o cambiar un estado el foco va al encabezado de la sección afectada (si no, se pierde al desmontar el diálogo).
  const hBitacora = useRef<HTMLHeadingElement>(null)
  const hCompromisos = useRef<HTMLHeadingElement>(null)
  const destinoFoco = useRef<HTMLElement | null>(null)
  const enfocarFinal = () => {
    const d = destinoFoco.current
    destinoFoco.current = null
    return d
  }
  const cerrar = (huboCambio = false) => {
    const abierto = dialogo?.tipo
    destinoFoco.current = huboCambio ? ((abierto === "registro" || abierto === "anular" ? hBitacora : hCompromisos).current) : null
    const destino = destinoFoco.current
    setDialogo(null)
    if (destino) requestAnimationFrame(() => destino.focus())
  }
  const vencidos = compromisos.filter((c) => c.vencido).length
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <h1 className="break-words">{nombreEstudiante(m.estudiante)}</h1>
            {m.estado === "retirada" && <ToneBadge tone="warning">Matrícula retirada</ToneBadge>}
          </CardTitle>
          <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="break-words">{m.curso.nombre}</span>
            <EstadoCursoBadge estado={m.curso.estado} etiqueta={m.curso.estadoEtiqueta} />
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Correo</dt>
              <dd>
                <a href={`mailto:${m.estudiante.correo}`} className="inline-flex min-h-11 items-center gap-1.5 break-all underline-offset-4 hover:underline">
                  <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  {m.estudiante.correo}
                </a>
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Matrícula</dt>
              <dd className="font-medium">{etiquetaEstadoMatricula[m.estado] ?? m.estado}</dd>
            </div>
            {m.matriculadaEn && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">Matriculado el</dt>
                <dd className="font-medium">{m.matriculadaEn.texto}</dd>
              </div>
            )}
            {m.retiradaEn && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">Retirado el</dt>
                <dd className="font-medium">{m.retiradaEn.texto}</dd>
              </div>
            )}
          </dl>
          {!escribe && (
            <Alert>
              <Info />
              <AlertTitle>Solo lectura</AlertTitle>
              <AlertDescription>{m.estado === "retirada" ? "La matrícula está retirada: puedes consultar el seguimiento, pero no añadir ni cambiar nada." : "Con el curso en este estado solo puedes consultar el seguimiento."}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Riesgo académico</h2>
          </CardTitle>
          <CardDescription>Nivel calculado solo con las asignaturas que tienes asignadas, con el detalle de cada una.</CardDescription>
        </CardHeader>
        <CardContent>
          <SeccionRiesgo riesgo={detalle.riesgo} titulo="Nivel en tus asignaturas" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Indicadores</h2>
          </CardTitle>
          <CardDescription>Hechos académicos de las asignaturas que tienes asignadas; el nivel de riesgo va aparte.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {indicadores ? <SeccionIndicadores indicadores={indicadores} enlaces={enlacesTutor} nivel={3} /> : <p className="text-sm text-muted-foreground">Los indicadores no están disponibles por ahora.</p>}
          <NotasProvisionales notas={notasProvisionales} />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 ref={hBitacora} tabIndex={-1} className="outline-none">
                Bitácora
              </h2>
            </CardTitle>
            <CardDescription>Contactos, seguimientos y observaciones; el más reciente primero.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {escribe && (
              <Button className="min-h-11 self-start" onClick={() => setDialogo({ tipo: "registro" })}>
                <ClipboardPlus data-icon="inline-start" />
                Nuevo registro
              </Button>
            )}
            <ListaRegistros
              registros={registros}
              vacio="Todavía no hay registros. El primer contacto inicia la bitácora."
              acciones={(r) =>
                puedeAnularRegistro(r, usuarioId, escribe) && (
                  <Button variant="outline" className="min-h-11 self-start" onClick={() => setDialogo({ tipo: "anular", registro: r })}>
                    <Ban data-icon="inline-start" />
                    Anular
                  </Button>
                )
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2 ref={hCompromisos} tabIndex={-1} className="outline-none">
                Compromisos
              </h2>
            </CardTitle>
            <CardDescription aria-live="polite">{vencidos > 0 ? `${vencidos} vencido${vencidos === 1 ? "" : "s"}. ` : ""}Acuerdos con fecha límite.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {escribe && (
              <Button className="min-h-11 self-start" onClick={() => setDialogo({ tipo: "compromiso" })}>
                <Handshake data-icon="inline-start" />
                Nuevo compromiso
              </Button>
            )}
            <ListaCompromisos
              compromisos={compromisos}
              vacio="Todavía no hay compromisos."
              acciones={(c) =>
                puedeCambiarEstado(c, escribe) && (
                  <Button variant="outline" className="min-h-11 self-start" onClick={() => setDialogo({ tipo: "estado", compromiso: c })}>
                    <Pencil data-icon="inline-start" />
                    Cambiar estado
                  </Button>
                )
              }
            />
          </CardContent>
        </Card>
      </div>

      {dialogo?.tipo === "registro" && <DialogoRegistro matriculaId={m.id} asignaturas={asignaturas} onClose={cerrar} finalFocus={enfocarFinal} />}
      {dialogo?.tipo === "compromiso" && <DialogoCompromiso matriculaId={m.id} registros={registros} onClose={cerrar} finalFocus={enfocarFinal} />}
      {dialogo?.tipo === "estado" && <DialogoEstado matriculaId={m.id} compromiso={dialogo.compromiso} onClose={cerrar} finalFocus={enfocarFinal} />}
      {dialogo?.tipo === "anular" && <DialogoAnular matriculaId={m.id} registro={dialogo.registro} asignaturas={asignaturas} onClose={cerrar} finalFocus={enfocarFinal} />}
    </div>
  )
}
