"use client"

import { ETIQUETA_ZONA } from "@/lib/config/region"
import { useEffect, useState, useTransition } from "react"
import { usePathname, useRouter } from "next/navigation"
import { toast } from "sonner"
import { Ban, CalendarClock, ClipboardList, History, Inbox, Loader2, Send, UserCheck } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { StatCard } from "@/components/stat-card"
import { ToneBadge } from "@/components/status/status-badge"
import {
  anularOfertaAction,
  decidirAction,
  historialDecisionesAction,
  ofrecerVacanteAction,
  type ResultadoAccion,
} from "@/lib/admisiones/actions"
import {
  MOTIVO_MINIMO,
  etiquetaEstadoOferta,
  etiquetaResultado,
  fechaCortaLegible,
  fechaDiaLegible,
  fechaHoraLegible,
  mananaEcuador,
  motivoObligatorio,
  nombreCompleto,
  requiereMotivoSalto,
  resultadosPermitidos,
  tonoEstadoOferta,
  type DecisionApi,
  type EstadoDecidible,
  type OfertaApi,
  type PersonaApi,
  type ResultadoAdmisionApi,
  type ResumenAdmisionesApi,
} from "@/lib/admisiones/tipos"
import { etiquetaEstadoConvocatoria } from "@/lib/convocatorias/tipos"

export interface OpcionConvocatoria {
  id: string
  nombre: string
  programa: string
}

type Dialogo =
  | { tipo: "decidir"; postulacionId: string; persona: PersonaApi; actual: EstadoDecidible; inicial?: ResultadoAdmisionApi }
  | { tipo: "ofrecer"; postulacionId: string; persona: PersonaApi }
  | { tipo: "anular"; oferta: OfertaApi }
  | { tipo: "historial"; postulacionId: string; persona: PersonaApi }

/** Admisiones y lista de espera (§7): decisiones, cupos y ofertas de vacante de una convocatoria. */
export function AdmisionesGestion({
  convocatorias,
  resumen,
  esAdministrador,
}: {
  convocatorias: OpcionConvocatoria[]
  resumen: ResumenAdmisionesApi
  esAdministrador: boolean
}) {
  const router = useRouter()
  const ruta = usePathname()
  const [dialogo, setDialogo] = useState<Dialogo | null>(null)
  const { cupos, admiteDecisiones } = resumen
  const opciones = convocatorias.map((c) => ({ value: c.id, label: `${c.nombre} · ${c.programa}` }))
  const pendientes = resumen.ofertas.filter((o) => o.estado === "pendiente")

  return (
    <div className="flex flex-col gap-6">
      <Field className="max-w-xl">
        <FieldLabel id="etiqueta-convocatoria">Convocatoria</FieldLabel>
        <Select
          items={opciones}
          value={resumen.convocatoria.id}
          onValueChange={(v) => v && v !== resumen.convocatoria.id && router.push(`${ruta}?convocatoria=${encodeURIComponent(v as string)}`)}
        >
          <SelectTrigger className="w-full" aria-labelledby="etiqueta-convocatoria">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {opciones.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <FieldDescription>
          Estado de la convocatoria: {etiquetaEstadoConvocatoria[resumen.convocatoria.estado]}.
        </FieldDescription>
      </Field>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Cupos totales" value={String(cupos.total)} hint="Definidos en la convocatoria" icon={ClipboardList} />
        <StatCard label="Asignados" value={String(cupos.asignados)} hint="Postulantes admitidos" icon={UserCheck} />
        <StatCard label="Ofertas pendientes" value={String(cupos.reservadosPorOfertas)} hint="Reservan un cupo mientras esperan respuesta" icon={Send} />
        <StatCard label="Disponibles" value={String(cupos.disponibles)} hint="Total menos asignados y ofertas pendientes" icon={Inbox} />
      </div>

      {!admiteDecisiones && (
        <Alert>
          <Ban />
          <AlertTitle>Esta convocatoria no admite cambios</AlertTitle>
          <AlertDescription>
            Con la convocatoria en estado «{etiquetaEstadoConvocatoria[resumen.convocatoria.estado]}» no se pueden registrar decisiones ni ofertas. Puedes
            consultar la información.
          </AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="por-decidir">
        <TabsList className="h-auto w-full flex-wrap justify-start sm:w-fit">
          <TabsTrigger value="por-decidir">Por decidir ({resumen.validadasSinDecision.length})</TabsTrigger>
          <TabsTrigger value="lista">Lista de espera ({resumen.listaEspera.length})</TabsTrigger>
          <TabsTrigger value="ofertas">Ofertas ({resumen.ofertas.length})</TabsTrigger>
          <TabsTrigger value="admitidas">Admitidas ({resumen.admitidas.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="por-decidir" className="mt-4">
          <Lista
            vacio={{ titulo: "No hay postulaciones por decidir", descripcion: "Aquí aparecen las postulaciones validadas que aún no tienen una decisión de admisión." }}
            columnas={["Postulante", "Validada", "Acciones"]}
            filas={resumen.validadasSinDecision.map((v) => ({
              id: v.postulacionId,
              persona: v.postulante,
              dato: fechaCortaLegible(v.validadaEn),
              etiquetaDato: "Validada",
              acciones: (
                <>
                  <Button
                    size="sm"
                    disabled={!admiteDecisiones}
                    onClick={() => setDialogo({ tipo: "decidir", postulacionId: v.postulacionId, persona: v.postulante, actual: "validada" })}
                  >
                    Decidir
                  </Button>
                  <BotonHistorial onClick={() => setDialogo({ tipo: "historial", postulacionId: v.postulacionId, persona: v.postulante })} persona={v.postulante} />
                </>
              ),
            }))}
          />
        </TabsContent>

        <TabsContent value="lista" className="mt-4 flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">
            El orden es por fecha de validación. Quien tiene una oferta pendiente conserva su posición.
          </p>
          <Lista
            vacio={{ titulo: "La lista de espera está vacía", descripcion: "Las postulaciones que pases a «Lista de espera» aparecen aquí, en orden de llegada." }}
            columnas={["Posición", "Postulante", "Validada", "Estado", "Acciones"]}
            filas={resumen.listaEspera.map((e) => ({
              id: e.postulacionId,
              posicion: e.posicion,
              persona: e.postulante,
              dato: fechaCortaLegible(e.validadaEn),
              etiquetaDato: "Validada",
              estado: e.ofertaPendienteId ? <ToneBadge tone="warning">Con oferta pendiente</ToneBadge> : undefined,
              acciones: (
                <>
                  {!e.ofertaPendienteId && (
                    <Button
                      size="sm"
                      disabled={!admiteDecisiones || cupos.disponibles === 0}
                      title={cupos.disponibles === 0 ? "No quedan cupos disponibles" : undefined}
                      onClick={() => setDialogo({ tipo: "ofrecer", postulacionId: e.postulacionId, persona: e.postulante })}
                    >
                      <Send data-icon="inline-start" />
                      Ofrecer vacante
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!admiteDecisiones}
                    onClick={() => setDialogo({ tipo: "decidir", postulacionId: e.postulacionId, persona: e.postulante, actual: "lista_espera", inicial: "no_admitida" })}
                  >
                    No admitir
                  </Button>
                  <BotonHistorial onClick={() => setDialogo({ tipo: "historial", postulacionId: e.postulacionId, persona: e.postulante })} persona={e.postulante} />
                </>
              ),
            }))}
          />
          {admiteDecisiones && cupos.disponibles === 0 && resumen.listaEspera.length > 0 && (
            <p className="text-xs text-muted-foreground">No hay cupos disponibles: para ofrecer una vacante primero debe liberarse un cupo.</p>
          )}
        </TabsContent>

        <TabsContent value="ofertas" className="mt-4">
          <Lista
            vacio={{ titulo: "Todavía no hay ofertas de vacante", descripcion: "Las ofertas que envíes a la lista de espera aparecen aquí con su plazo y su estado." }}
            columnas={["Postulante", "Plazo", "Estado", "Acciones"]}
            filas={resumen.ofertas.map((o) => ({
              id: o.id,
              persona: o.postulante,
              dato: `hasta el ${fechaDiaLegible(o.fechaLimite)}`,
              etiquetaDato: "Plazo",
              estado: <ToneBadge tone={tonoEstadoOferta[o.estado]}>{etiquetaEstadoOferta[o.estado]}</ToneBadge>,
              detalle: [
                `Enviada el ${fechaHoraLegible(o.enviadaEn)} por ${o.creadaPor}`,
                o.respondidaEn ? `Respondida el ${fechaHoraLegible(o.respondidaEn)}` : null,
                o.motivoSalto ? `Salto de la lista: ${o.motivoSalto}` : null,
                o.motivoAnulacion ? `Motivo de anulación: ${o.motivoAnulacion}` : null,
              ].filter((x): x is string => x !== null),
              acciones: (
                <>
                  {o.estado === "pendiente" && (
                    <Button size="sm" variant="outline" disabled={!admiteDecisiones} onClick={() => setDialogo({ tipo: "anular", oferta: o })}>
                      Anular
                    </Button>
                  )}
                  <BotonHistorial onClick={() => setDialogo({ tipo: "historial", postulacionId: o.postulacionId, persona: o.postulante })} persona={o.postulante} />
                </>
              ),
            }))}
          />
          {pendientes.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Las ofertas vencidas se marcan solas cuando termina su plazo ({ETIQUETA_ZONA}).</p>}
        </TabsContent>

        <TabsContent value="admitidas" className="mt-4">
          <Lista
            vacio={{ titulo: "Aún no hay postulantes admitidos", descripcion: "Aquí aparecen quienes tienen un cupo asignado, por decisión directa o por aceptar una oferta." }}
            columnas={["Postulante", "Asignada", "Estado", "Acciones"]}
            filas={resumen.admitidas.map((a) => ({
              id: a.postulacionId,
              persona: a.postulante,
              dato: fechaCortaLegible(a.asignadaEn),
              etiquetaDato: "Asignada",
              estado: a.ofertaId ? <ToneBadge tone="info">Por oferta</ToneBadge> : undefined,
              acciones: (
                <>
                  {esAdministrador && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!admiteDecisiones}
                      onClick={() => setDialogo({ tipo: "decidir", postulacionId: a.postulacionId, persona: a.postulante, actual: "admitida" })}
                    >
                      Cambiar decisión
                    </Button>
                  )}
                  <BotonHistorial onClick={() => setDialogo({ tipo: "historial", postulacionId: a.postulacionId, persona: a.postulante })} persona={a.postulante} />
                </>
              ),
            }))}
          />
          {!esAdministrador && resumen.admitidas.length > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">Solo el administrador puede cambiar una decisión ya tomada.</p>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={dialogo !== null} onOpenChange={(o) => !o && setDialogo(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          {dialogo?.tipo === "decidir" && (
            <DialogoDecidir key={dialogo.postulacionId + dialogo.actual} {...dialogo} disponibles={cupos.disponibles} esAdministrador={esAdministrador} onCerrar={() => setDialogo(null)} />
          )}
          {dialogo?.tipo === "ofrecer" && (
            <DialogoOfrecer key={dialogo.postulacionId} {...dialogo} salta={requiereMotivoSalto(resumen.listaEspera, dialogo.postulacionId)} maxima={resumen.fechaLimiteMaxima} onCerrar={() => setDialogo(null)} />
          )}
          {dialogo?.tipo === "anular" && <DialogoAnular key={dialogo.oferta.id} oferta={dialogo.oferta} onCerrar={() => setDialogo(null)} />}
          {dialogo?.tipo === "historial" && <DialogoHistorial key={dialogo.postulacionId} postulacionId={dialogo.postulacionId} persona={dialogo.persona} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ------------------------------------------------------------------ lista (tabla en escritorio, tarjetas en móvil)

interface Fila {
  id: string
  posicion?: number
  persona: PersonaApi
  dato: string
  etiquetaDato: string
  estado?: React.ReactNode
  detalle?: string[]
  acciones: React.ReactNode
}

function Lista({ vacio, columnas, filas }: { vacio: { titulo: string; descripcion: string }; columnas: string[]; filas: Fila[] }) {
  if (filas.length === 0) {
    return (
      <Card className="py-0">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Inbox />
            </EmptyMedia>
            <EmptyTitle>{vacio.titulo}</EmptyTitle>
            <EmptyDescription>{vacio.descripcion}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Card>
    )
  }
  const conPosicion = columnas[0] === "Posición"
  const conEstado = columnas.includes("Estado")
  return (
    <>
      <ul className="flex flex-col gap-3 md:hidden">
        {filas.map((f) => (
          <li key={f.id} className="flex flex-col gap-3 rounded-tarjeta esmerilado p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <Persona persona={f.persona} posicion={f.posicion} />
              {f.estado}
            </div>
            <p className="text-sm text-muted-foreground">
              {f.etiquetaDato}: <span className="text-foreground tabular-nums">{f.dato}</span>
            </p>
            {f.detalle?.map((d) => (
              <p key={d} className="text-xs text-muted-foreground">
                {d}
              </p>
            ))}
            <div className="flex flex-wrap gap-2">{f.acciones}</div>
          </li>
        ))}
      </ul>
      <Card className="hidden py-0 md:block">
        <Table>
          <TableHeader>
            <TableRow>
              {columnas.map((c, i) => (
                <TableHead key={c} className={i === 0 ? "pl-4" : i === columnas.length - 1 ? "pr-4 text-right" : undefined}>
                  {c}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filas.map((f) => (
              <TableRow key={f.id}>
                {conPosicion && <TableCell className="pl-4 font-medium tabular-nums">{f.posicion}</TableCell>}
                <TableCell className={conPosicion ? undefined : "pl-4"}>
                  <Persona persona={f.persona} />
                  {f.detalle?.map((d) => (
                    <p key={d} className="mt-1 text-xs text-muted-foreground">
                      {d}
                    </p>
                  ))}
                </TableCell>
                <TableCell className="text-sm tabular-nums">{f.dato}</TableCell>
                {conEstado && <TableCell>{f.estado}</TableCell>}
                <TableCell className="pr-4">
                  <div className="flex flex-wrap justify-end gap-2">{f.acciones}</div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  )
}

function Persona({ persona, posicion }: { persona: PersonaApi; posicion?: number }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="font-medium">
        {posicion !== undefined && <span className="mr-2 text-muted-foreground tabular-nums">N.º {posicion}</span>}
        {nombreCompleto(persona)}
      </span>
      <span className="text-xs break-all text-muted-foreground">
        {persona.identificacion} · {persona.correo}
      </span>
    </div>
  )
}

function BotonHistorial({ onClick, persona }: { onClick: () => void; persona: PersonaApi }) {
  return (
    <Button size="sm" variant="ghost" onClick={onClick} aria-label={`Historial de decisiones de ${nombreCompleto(persona)}`}>
      <History data-icon="inline-start" />
      Historial
    </Button>
  )
}

// ------------------------------------------------------------------ diálogos

function useAccion(onCerrar: () => void) {
  const router = useRouter()
  const [pendiente, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  function correr(accion: () => Promise<ResultadoAccion>, exito: string) {
    setError(null)
    startTransition(async () => {
      let r: ResultadoAccion
      try {
        r = await accion()
      } catch {
        r = { ok: false, mensaje: "No se pudo conectar con el servidor. Inténtalo de nuevo." }
      }
      if (r.ok) {
        toast.success(exito)
        onCerrar()
        router.refresh()
      } else {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
      }
    })
  }
  return { pendiente, error, correr }
}

function ErrorDialogo({ mensaje }: { mensaje: string | null }) {
  if (!mensaje) return null
  return (
    <Alert variant="destructive" role="alert">
      <AlertDescription>{mensaje}</AlertDescription>
    </Alert>
  )
}

function DialogoDecidir({
  postulacionId,
  persona,
  actual,
  inicial,
  disponibles,
  esAdministrador,
  onCerrar,
}: {
  postulacionId: string
  persona: PersonaApi
  actual: EstadoDecidible
  inicial?: ResultadoAdmisionApi
  disponibles: number
  esAdministrador: boolean
  onCerrar: () => void
}) {
  const permitidos = resultadosPermitidos(actual, esAdministrador)
  const [resultado, setResultado] = useState<ResultadoAdmisionApi>(inicial ?? permitidos[0])
  const [motivo, setMotivo] = useState("")
  const { pendiente, error, correr } = useAccion(onCerrar)
  const exigeMotivo = motivoObligatorio(actual, resultado)
  const sinCupo = resultado === "admitida" && disponibles === 0
  const invalido = (exigeMotivo && motivo.trim().length < MOTIVO_MINIMO) || sinCupo

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) correr(() => decidirAction(postulacionId, resultado, motivo), `Decisión registrada: ${etiquetaResultado[resultado]}`)
      }}
    >
      <DialogHeader>
        <DialogTitle>{actual === "validada" ? "Decidir la admisión" : "Cambiar la decisión"}</DialogTitle>
        <DialogDescription>
          {nombreCompleto(persona)} · {persona.identificacion}
          {actual !== "validada" && ` · ahora: ${etiquetaResultado[actual]}`}
        </DialogDescription>
      </DialogHeader>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Resultado</legend>
        {permitidos.map((r) => (
          <label key={r} className="flex items-center gap-2 rounded-xl border p-3 text-sm has-[:checked]:border-primary">
            <input type="radio" name="resultado" value={r} checked={resultado === r} onChange={() => setResultado(r)} className="size-4 accent-primary" />
            {etiquetaResultado[r]}
          </label>
        ))}
      </fieldset>
      {sinCupo && <ErrorDialogo mensaje="No quedan cupos disponibles: no se puede admitir. Puedes pasarla a la lista de espera." />}
      {actual === "lista_espera" && (
        <p className="text-xs text-muted-foreground">Desde la lista de espera se admite ofreciendo una vacante.</p>
      )}
      <Field>
        <FieldLabel htmlFor="motivo-decision">{exigeMotivo ? "Motivo" : "Observaciones (opcional)"}</FieldLabel>
        <Textarea id="motivo-decision" value={motivo} maxLength={1000} required={exigeMotivo} onChange={(e) => setMotivo(e.target.value)} />
        <FieldDescription>Queda en el historial y en la auditoría. El postulante recibe un correo con el resultado.</FieldDescription>
      </Field>
      <ErrorDialogo mensaje={error} />
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCerrar}>
          Cancelar
        </Button>
        <Button type="submit" variant={resultado === "no_admitida" ? "destructive" : "default"} disabled={pendiente || invalido}>
          {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
          Registrar decisión
        </Button>
      </DialogFooter>
    </form>
  )
}

function DialogoOfrecer({
  postulacionId,
  persona,
  salta,
  maxima,
  onCerrar,
}: {
  postulacionId: string
  persona: PersonaApi
  salta: boolean
  maxima: string | null
  onCerrar: () => void
}) {
  const [fecha, setFecha] = useState("")
  const [motivoSalto, setMotivoSalto] = useState("")
  const { pendiente, error, correr } = useAccion(onCerrar)
  const minima = mananaEcuador()
  const fueraDePlazo = !!maxima && maxima < minima
  const invalido = !fecha || fecha < minima || (!!maxima && fecha > maxima) || (salta && motivoSalto.trim().length < MOTIVO_MINIMO)

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) correr(() => ofrecerVacanteAction(postulacionId, fecha, motivoSalto), "Oferta enviada")
      }}
    >
      <DialogHeader>
        <DialogTitle>Ofrecer una vacante</DialogTitle>
        <DialogDescription>
          {nombreCompleto(persona)} · {persona.identificacion}. La oferta reserva un cupo hasta que responda, venza o se anule.
        </DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="fecha-limite">Fecha límite para responder</FieldLabel>
        <Input id="fecha-limite" type="date" min={minima} max={maxima ?? undefined} value={fecha} required onChange={(e) => setFecha(e.target.value)} />
        <FieldDescription>
          Puede responder hasta el final de ese día ({ETIQUETA_ZONA}){fecha ? `: ${fechaDiaLegible(fecha)}` : ""}.
          {maxima && !fueraDePlazo && ` Como máximo, el ${fechaDiaLegible(maxima)} (día anterior al inicio del curso).`}
        </FieldDescription>
        {fueraDePlazo && (
          <FieldDescription className="text-destructive">
            Ya no queda plazo: la fecha límite tendría que ser anterior al inicio del curso.
          </FieldDescription>
        )}
      </Field>
      {salta && (
        <Field>
          <FieldLabel htmlFor="motivo-salto">Por qué se salta a quien va primero</FieldLabel>
          <Textarea id="motivo-salto" value={motivoSalto} maxLength={500} required onChange={(e) => setMotivoSalto(e.target.value)} />
          <FieldDescription>Esta persona no es la primera de la lista de espera: el motivo queda registrado.</FieldDescription>
        </Field>
      )}
      <ErrorDialogo mensaje={error} />
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCerrar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pendiente || invalido}>
          {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
          <CalendarClock data-icon="inline-start" />
          Enviar oferta
        </Button>
      </DialogFooter>
    </form>
  )
}

function DialogoAnular({ oferta, onCerrar }: { oferta: OfertaApi; onCerrar: () => void }) {
  const [motivo, setMotivo] = useState("")
  const { pendiente, error, correr } = useAccion(onCerrar)
  const invalido = motivo.trim().length < MOTIVO_MINIMO
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) correr(() => anularOfertaAction(oferta.id, motivo), "Oferta anulada")
      }}
    >
      <DialogHeader>
        <DialogTitle>Anular la oferta</DialogTitle>
        <DialogDescription>
          {nombreCompleto(oferta.postulante)} · plazo hasta el {fechaDiaLegible(oferta.fechaLimite)}. Se libera el cupo reservado y la persona sigue en la lista de
          espera con su posición.
        </DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="motivo-anulacion">Motivo</FieldLabel>
        <Textarea id="motivo-anulacion" value={motivo} maxLength={500} required onChange={(e) => setMotivo(e.target.value)} />
      </Field>
      <ErrorDialogo mensaje={error} />
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCerrar}>
          Volver
        </Button>
        <Button type="submit" variant="destructive" disabled={pendiente || invalido}>
          {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
          Anular oferta
        </Button>
      </DialogFooter>
    </form>
  )
}

function DialogoHistorial({ postulacionId, persona }: { postulacionId: string; persona: PersonaApi }) {
  const [decisiones, setDecisiones] = useState<DecisionApi[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vigente = true
    historialDecisionesAction(postulacionId)
      .then((r) => {
        if (!vigente) return
        if (r.ok) setDecisiones(r.decisiones)
        else setError(r.mensaje)
      })
      .catch(() => {
        if (vigente) setError("No se pudo conectar con el servidor. Inténtalo de nuevo.")
      })
    return () => {
      vigente = false
    }
  }, [postulacionId])

  return (
    <>
      <DialogHeader>
        <DialogTitle>Historial de decisiones</DialogTitle>
        <DialogDescription>
          {nombreCompleto(persona)} · {persona.identificacion}
        </DialogDescription>
      </DialogHeader>
      {error ? (
        <ErrorDialogo mensaje={error} />
      ) : decisiones === null ? (
        <div className="flex flex-col gap-2" aria-busy="true" role="status">
          <span className="sr-only">Cargando el historial</span>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : decisiones.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no hay decisiones de admisión para esta postulación.</p>
      ) : (
        <ol className="flex flex-col divide-y rounded-tarjeta esmerilado">
          {decisiones.map((d) => (
            <li key={d.id} className="flex flex-col gap-1 p-3 text-sm">
              <span className="font-medium">{etiquetaResultado[d.resultado]}</span>
              <span className="text-xs text-muted-foreground">
                {fechaHoraLegible(d.creadoEn)} · {d.responsable}
              </span>
              {d.observaciones && <span>{d.observaciones}</span>}
            </li>
          ))}
        </ol>
      )}
    </>
  )
}
