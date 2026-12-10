"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { usePathname, useRouter } from "next/navigation"
import { toast } from "sonner"
import { Ban, FileDown, History, Inbox, Loader2, UserPlus } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { ToneBadge } from "@/components/status/status-badge"
import { etiquetaEstadoConvocatoria } from "@/lib/convocatorias/tipos"
import { historialMatriculaAction, registrarMatriculaAction, retirarMatriculaAction } from "@/lib/matriculas/actions"
import {
  MOTIVO_MINIMO,
  etiquetaEstadoMatricula,
  fechaCortaLegible,
  fechaHoraLegible,
  nombreCompleto,
  tonoEstadoMatricula,
  type CandidatasApi,
  type HistorialMatriculaApi,
  type MatriculaApi,
  type PersonaApi,
} from "@/lib/matriculas/tipos"

export interface OpcionConvocatoria {
  id: string
  nombre: string
  programa: string
}

type Dialogo = { tipo: "registrar"; candidata: CandidatasApi["candidatas"][number] } | { tipo: "retirar"; matricula: MatriculaApi } | { tipo: "historial"; matricula: MatriculaApi }

const ERROR_RED = "No se pudo conectar con el servidor. Inténtalo de nuevo."

/** Matrículas (§8): candidatas con cupo vigente, registro manual, comprobante, historial y retiro de una convocatoria. */
export function MatriculasGestion({
  convocatorias,
  candidatas,
  matriculas,
}: {
  convocatorias: OpcionConvocatoria[]
  candidatas: CandidatasApi
  matriculas: MatriculaApi[]
}) {
  const router = useRouter()
  const ruta = usePathname()
  const [dialogo, setDialogo] = useState<Dialogo | null>(null)
  const [registrando, setRegistrando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // La pestaña inicial se elige una sola vez; después la controla el usuario (Base UI no admite cambiar defaultValue).
  const [pestana, setPestana] = useState<"candidatas" | "matriculas">(() =>
    candidatas.candidatas.length > 0 || matriculas.length === 0 ? "candidatas" : "matriculas",
  )
  const [, startTransition] = useTransition()
  const opciones = convocatorias.map((c) => ({ value: c.id, label: `${c.nombre} · ${c.programa}` }))
  const { convocatoria, admiteRegistro } = candidatas
  // Al cerrar un diálogo el foco vuelve al botón que lo abrió; si la fila cambió y el botón ya no existe, va al encabezado.
  const apertura = useRef<HTMLElement | null>(null)
  const titulo = useRef<HTMLHeadingElement>(null)
  const volverAlTitulo = useRef(false)
  const enfocarFinal = () => {
    const destino = !volverAlTitulo.current && apertura.current?.isConnected ? apertura.current : titulo.current
    volverAlTitulo.current = false
    return destino
  }

  function abrir(d: Dialogo, boton: HTMLElement) {
    apertura.current = boton
    setDialogo(d)
  }

  function registrar(postulacionId: string) {
    setError(null)
    setRegistrando(postulacionId)
    startTransition(async () => {
      let r: Awaited<ReturnType<typeof registrarMatriculaAction>>
      try {
        r = await registrarMatriculaAction(postulacionId)
      } catch {
        r = { ok: false, mensaje: ERROR_RED }
      }
      setRegistrando(null)
      if (r.ok) {
        toast.success("Matrícula registrada")
        router.refresh()
        // La fila de la candidata desaparece: el foco pasa al encabezado para no perderse en el documento.
        titulo.current?.focus()
      } else {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
      }
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <Field className="max-w-xl">
        <FieldLabel id="etiqueta-convocatoria">Convocatoria</FieldLabel>
        <Select
          items={opciones}
          value={convocatoria.id}
          onValueChange={(v) => v && v !== convocatoria.id && router.push(`${ruta}?convocatoria=${encodeURIComponent(v as string)}`)}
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
      </Field>

      <h2 ref={titulo} tabIndex={-1} className="text-lg font-semibold tracking-tight text-balance outline-none">
        {convocatoria.nombre}
        <span className="block text-sm font-normal text-muted-foreground">
          {convocatoria.programa.nombre} · {etiquetaEstadoConvocatoria[convocatoria.estado]}
        </span>
      </h2>

      {!admiteRegistro && (
        <Alert>
          <Ban />
          <AlertTitle>No se pueden registrar matrículas ahora</AlertTitle>
          <AlertDescription>
            Solo se registran matrículas con la convocatoria en Preparación o En curso; esta está en «{etiquetaEstadoConvocatoria[convocatoria.estado]}». Puedes
            consultar las matrículas existentes y descargar sus comprobantes.
          </AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>No se pudo registrar la matrícula</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Tabs value={pestana} onValueChange={(v) => setPestana(v as "candidatas" | "matriculas")}>
        <TabsList className="h-auto w-full flex-wrap justify-start sm:w-fit">
          <TabsTrigger value="candidatas">Por matricular ({candidatas.candidatas.length})</TabsTrigger>
          <TabsTrigger value="matriculas">Matrículas ({matriculas.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="candidatas" className="mt-4 flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">Postulaciones admitidas con cupo vigente que todavía no tienen matrícula.</p>
          <Lista
            vacio={{ titulo: "No hay candidatas por matricular", descripcion: "Aquí aparecen las postulaciones admitidas con cupo vigente que aún no tienen matrícula." }}
            columnas={["Postulante", "Cupo asignado", "Acciones"]}
            filas={candidatas.candidatas.map((c) => ({
              id: c.postulacionId,
              persona: c.postulante,
              dato: fechaCortaLegible(c.asignadaEn),
              etiquetaDato: "Cupo asignado",
              acciones: (
                <Button
                  size="sm"
                  disabled={!admiteRegistro || registrando !== null}
                  aria-label={`Registrar matrícula de ${nombreCompleto(c.postulante)}`}
                  onClick={(e) => abrir({ tipo: "registrar", candidata: c }, e.currentTarget)}
                >
                  {registrando === c.postulacionId ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <UserPlus data-icon="inline-start" />}
                  Registrar matrícula
                </Button>
              ),
            }))}
          />
        </TabsContent>

        <TabsContent value="matriculas" className="mt-4">
          <Lista
            vacio={{ titulo: "Todavía no hay matrículas", descripcion: "Las matrículas que registres aparecen aquí con su comprobante y su historial." }}
            columnas={["Estudiante", "Matriculada", "Estado", "Acciones"]}
            filas={matriculas.map((m) => ({
              id: m.id,
              persona: m.estudiante,
              dato: fechaCortaLegible(m.matriculadaEn),
              etiquetaDato: "Matriculada",
              estado: <ToneBadge tone={tonoEstadoMatricula[m.estado]}>{etiquetaEstadoMatricula[m.estado]}</ToneBadge>,
              detalle: [
                `Código ${m.codigo} · registrada por ${m.responsable}`,
                m.estado === "finalizada" && m.finalizadaEn ? `Finalizada el ${fechaCortaLegible(m.finalizadaEn)}` : null,
                m.estado === "retirada" && m.retiradaEn
                  ? `Retirada el ${fechaCortaLegible(m.retiradaEn)}${m.retiradaPor ? ` por ${m.retiradaPor}` : ""}${m.motivoRetiro ? `. Motivo: ${m.motivoRetiro}` : ""}`
                  : null,
              ].filter((x): x is string => x !== null),
              acciones: (
                <>
                  <Button size="sm" variant="outline" render={<a href={`/descargas/matriculas/${encodeURIComponent(m.id)}`} />} aria-label={`Descargar el comprobante de ${nombreCompleto(m.estudiante)}`}>
                    <FileDown data-icon="inline-start" />
                    Comprobante
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Historial de la matrícula de ${nombreCompleto(m.estudiante)}`}
                    onClick={(e) => abrir({ tipo: "historial", matricula: m }, e.currentTarget)}
                  >
                    <History data-icon="inline-start" />
                    Historial
                  </Button>
                  {m.estado === "vigente" && (
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`Retirar la matrícula de ${nombreCompleto(m.estudiante)}`}
                      onClick={(e) => abrir({ tipo: "retirar", matricula: m }, e.currentTarget)}
                    >
                      Retirar
                    </Button>
                  )}
                </>
              ),
            }))}
          />
        </TabsContent>
      </Tabs>

      <Dialog open={dialogo !== null} onOpenChange={(o) => !o && setDialogo(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" finalFocus={enfocarFinal}>
          {dialogo?.tipo === "registrar" && (
            <DialogoRegistrar
              key={dialogo.candidata.postulacionId}
              persona={dialogo.candidata.postulante}
              onCerrar={(confirmada) => {
                // Al confirmar, la fila desaparece al refrescar: el foco pasa al encabezado.
                volverAlTitulo.current = confirmada
                setDialogo(null)
                if (confirmada) registrar(dialogo.candidata.postulacionId)
              }}
            />
          )}
          {dialogo?.tipo === "retirar" && (
            <DialogoRetirar
              key={dialogo.matricula.id}
              matricula={dialogo.matricula}
              onCerrar={(retirada) => {
                // Tras retirar, el botón «Retirar» desaparece de la fila.
                volverAlTitulo.current = retirada
                setDialogo(null)
              }}
            />
          )}
          {dialogo?.tipo === "historial" && <DialogoHistorial key={dialogo.matricula.id} matricula={dialogo.matricula} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ------------------------------------------------------------------ lista (tabla en escritorio, tarjetas en móvil)

interface Fila {
  id: string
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
  const conEstado = columnas.includes("Estado")
  return (
    <>
      <ul className="flex flex-col gap-3 md:hidden">
        {filas.map((f) => (
          <li key={f.id} className="flex flex-col gap-3 rounded-tarjeta esmerilado p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <Persona persona={f.persona} />
              {f.estado}
            </div>
            <p className="text-sm text-muted-foreground">
              {f.etiquetaDato}: <span className="text-foreground tabular-nums">{f.dato}</span>
            </p>
            {f.detalle?.map((d) => (
              <p key={d} className="text-xs break-words text-muted-foreground">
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
                <TableCell className="pl-4 whitespace-normal">
                  <Persona persona={f.persona} />
                  {f.detalle?.map((d) => (
                    <p key={d} className="mt-1 text-xs break-words text-muted-foreground">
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

function Persona({ persona }: { persona: PersonaApi }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="font-medium">{nombreCompleto(persona)}</span>
      <span className="text-xs break-all text-muted-foreground">
        {persona.identificacion} · {persona.correo}
      </span>
    </div>
  )
}

// ------------------------------------------------------------------ diálogos

function DialogoRegistrar({ persona, onCerrar }: { persona: PersonaApi; onCerrar: (confirmada: boolean) => void }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Registrar la matrícula</DialogTitle>
        <DialogDescription>
          {nombreCompleto(persona)} · {persona.identificacion}. Se generará el comprobante en PDF. La matrícula no se puede borrar: solo podrá retirarse después.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={() => onCerrar(false)}>
          Volver
        </Button>
        <Button type="button" onClick={() => onCerrar(true)}>
          Registrar matrícula
        </Button>
      </DialogFooter>
    </>
  )
}

function DialogoRetirar({ matricula, onCerrar }: { matricula: MatriculaApi; onCerrar: (retirada: boolean) => void }) {
  const router = useRouter()
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pendiente, startTransition] = useTransition()
  const invalido = motivo.trim().length < MOTIVO_MINIMO

  function retirar() {
    setError(null)
    startTransition(async () => {
      let r: Awaited<ReturnType<typeof retirarMatriculaAction>>
      try {
        r = await retirarMatriculaAction(matricula.id, motivo)
      } catch {
        r = { ok: false, mensaje: ERROR_RED }
      }
      if (r.ok) {
        toast.success("Matrícula retirada")
        onCerrar(true)
        router.refresh()
      } else {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
      }
    })
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) retirar()
      }}
    >
      <DialogHeader>
        <DialogTitle>Retirar la matrícula</DialogTitle>
        <DialogDescription>
          {nombreCompleto(matricula.estudiante)} · {matricula.estudiante.identificacion}. El retiro no libera el cupo ni cambia la postulación; queda en el
          historial con tu nombre y el motivo. El retiro es definitivo y no admite reincorporación: quien vuelva debe matricularse en otra convocatoria.
        </DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="motivo-retiro">Motivo del retiro</FieldLabel>
        <Textarea
          id="motivo-retiro"
          value={motivo}
          maxLength={500}
          required
          aria-describedby="ayuda-motivo-retiro"
          aria-invalid={error ? true : undefined}
          onChange={(e) => setMotivo(e.target.value)}
        />
        <FieldDescription id="ayuda-motivo-retiro">Obligatorio, de {MOTIVO_MINIMO} a 500 caracteres.</FieldDescription>
      </Field>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={() => onCerrar(false)}>
          Volver
        </Button>
        <Button type="submit" variant="destructive" disabled={pendiente || invalido}>
          {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
          Retirar matrícula
        </Button>
      </DialogFooter>
    </form>
  )
}

function DialogoHistorial({ matricula }: { matricula: MatriculaApi }) {
  const [historial, setHistorial] = useState<HistorialMatriculaApi[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vigente = true
    historialMatriculaAction(matricula.id)
      .then((r) => {
        if (!vigente) return
        if (r.ok) setHistorial(r.historial)
        else setError(r.mensaje)
      })
      .catch(() => {
        if (vigente) setError(ERROR_RED)
      })
    return () => {
      vigente = false
    }
  }, [matricula.id])

  return (
    <>
      <DialogHeader>
        <DialogTitle>Historial de la matrícula</DialogTitle>
        <DialogDescription>
          {nombreCompleto(matricula.estudiante)} · código {matricula.codigo}
        </DialogDescription>
      </DialogHeader>
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : historial === null ? (
        <div className="flex flex-col gap-2" aria-busy="true" role="status">
          <span className="sr-only">Cargando el historial</span>
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <ol className="flex flex-col divide-y">
          {historial.map((h) => (
            <li key={h.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
              <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {h.estadoAnterior ? `${etiquetaEstadoMatricula[h.estadoAnterior]} → ${etiquetaEstadoMatricula[h.estadoNuevo]}` : `Registrada como ${etiquetaEstadoMatricula[h.estadoNuevo]}`}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {fechaHoraLegible(h.creadoEn)} · {h.actor ?? "Cambio automático del sistema"}
              </span>
              {h.motivo && <p className="text-sm break-words">Motivo: {h.motivo}</p>}
            </li>
          ))}
        </ol>
      )}
    </>
  )
}
