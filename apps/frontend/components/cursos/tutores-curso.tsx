"use client"

import { useRef, useState } from "react"
import { Ban, Info, Mail, Pause, Play, Plus, Repeat, Square, UserRoundX } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ToneBadge } from "@/components/status/status-badge"
import { ErrorForm, Pie, useEnvio } from "@/components/cursos/curso-detalle"
import { asignarTutorAction, cambiarAsignacionTutorAction, reasignarTutorAction } from "@/lib/cursos/actions"
import {
  alcanceAsignacion,
  esVigente,
  etiquetaEstadoAsignacion,
  fechaInstante,
  nombreCompleto,
  tonoEstadoAsignacion,
  yaCubiertoPorCursoCompleto,
  type AccionAsignacionTutor,
  type AsignacionTutorApi,
  type CandidatoTutorApi,
  type EstadoCursoApi,
} from "@/lib/cursos/tipos"

const CURSO_COMPLETO = "__curso__"

type Dialogo = { tipo: "asignar" } | { tipo: "cambiar"; accion: AccionAsignacionTutor; asignacion: AsignacionTutorApi } | { tipo: "reasignar"; asignacion: AsignacionTutorApi }

const TEXTO_ACCION: Record<AccionAsignacionTutor, { titulo: string; boton: string; exito: string; ayuda: string }> = {
  suspender: { titulo: "Suspender la asignación", boton: "Suspender", exito: "Asignación suspendida", ayuda: "Mientras esté suspendida, el tutor no tiene acceso a esta parte del curso." },
  reactivar: { titulo: "Reactivar la asignación", boton: "Reactivar", exito: "Asignación reactivada", ayuda: "El tutor recupera el acceso." },
  finalizar: { titulo: "Finalizar la asignación", boton: "Finalizar", exito: "Asignación finalizada", ayuda: "La finalización es definitiva y queda en el historial." },
}

/**
 * Tutores del curso (§9, fase B): curso completo, por asignatura e historial. El administrador gestiona las
 * asignaciones (D-084); el coordinador solo consulta, con historial y motivos (D-095). `candidatos` es `null`
 * cuando el rol activo no es administrador: entonces no se ofrece ninguna acción.
 */
export function TutoresCurso({
  cursoId,
  estadoCurso,
  asignaturas,
  tutores,
  candidatos,
  errorCandidatos,
  candidatosTruncados,
}: {
  cursoId: string
  estadoCurso: EstadoCursoApi
  asignaturas: { id: string; nombre: string }[]
  tutores: AsignacionTutorApi[]
  candidatos: CandidatoTutorApi[] | null
  errorCandidatos?: string | null
  candidatosTruncados?: boolean
}) {
  // `ultimo` conserva el contenido durante la animación de cierre; `n` reinicia el formulario en cada apertura.
  const [abierto, setAbierto] = useState(false)
  const [ultimo, setUltimo] = useState<{ d: Dialogo; n: number } | null>(null)
  const dialogo = ultimo?.d ?? null
  const puedeGestionar = candidatos !== null
  // D-089: con el curso Finalizado o Cancelado solo se pueden finalizar asignaciones.
  const admiteCambios = estadoCurso === "en_preparacion" || estadoCurso === "en_curso" || estadoCurso === "suspendido"

  // Foco al cerrar: vuelve al botón que abrió el diálogo; si la acción lo quitó o movió, al encabezado de la sección.
  const apertura = useRef<HTMLElement | null>(null)
  const encabezado = useRef<HTMLHeadingElement>(null)
  const volverAlEncabezado = useRef(false)
  const enfocarFinal = () => {
    const destino = !volverAlEncabezado.current && apertura.current?.isConnected ? apertura.current : encabezado.current
    volverAlEncabezado.current = false
    return destino
  }
  const abrir = (d: Dialogo) => (e: React.MouseEvent<HTMLElement>) => {
    apertura.current = e.currentTarget
    setUltimo((u) => ({ d, n: (u?.n ?? 0) + 1 }))
    setAbierto(true)
  }
  const cerrar = (huboCambio = false) => {
    volverAlEncabezado.current = huboCambio
    setAbierto(false)
  }

  const vigentes = tutores.filter(esVigente)
  const historial = tutores.filter((a) => !esVigente(a))
  const delCurso = vigentes.filter((a) => a.asignatura === null)
  const porAsignatura = asignaturas
    .map((s) => ({ asignatura: s, lista: vigentes.filter((a) => a.asignatura?.id === s.id) }))
    .filter((g) => g.lista.length > 0)

  const fila = (a: AsignacionTutorApi) => <FilaAsignacion key={a.id} a={a} gestion={puedeGestionar ? { admiteCambios, abrir } : null} />

  return (
    <section aria-labelledby="titulo-tutores" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="titulo-tutores" ref={encabezado} tabIndex={-1} className="text-lg font-semibold tracking-tight outline-none">
          Tutores del curso
        </h2>
        {puedeGestionar && (
          <Button size="sm" disabled={!admiteCambios || Boolean(errorCandidatos)} onClick={abrir({ tipo: "asignar" })}>
            <Plus data-icon="inline-start" />
            Asignar tutor
          </Button>
        )}
      </div>

      {!puedeGestionar && (
        <Alert>
          <Info />
          <AlertTitle>Solo consulta</AlertTitle>
          <AlertDescription>Las asignaciones de tutores las gestiona el administrador. Aquí ves las de tu programa, con su historial y motivos.</AlertDescription>
        </Alert>
      )}
      {puedeGestionar && !admiteCambios && (
        <Alert>
          <Ban />
          <AlertTitle>Cambios limitados</AlertTitle>
          <AlertDescription>Con el curso en este estado solo se pueden finalizar asignaciones.</AlertDescription>
        </Alert>
      )}
      {puedeGestionar && errorCandidatos && <ErrorForm mensaje={`No se pudo cargar la lista de tutores: ${errorCandidatos}`} />}

      {vigentes.length === 0 && (
        <p className="flex items-center gap-2 rounded-tarjeta border border-dashed p-4 text-sm text-muted-foreground">
          <UserRoundX className="size-4 shrink-0" aria-hidden />
          Este curso no tiene tutores con asignación vigente.
        </p>
      )}

      {delCurso.length > 0 && (
        <div className="flex flex-col gap-3 rounded-tarjeta esmerilado p-4">
          <h3 className="font-medium">Curso completo</h3>
          <p className="text-xs text-muted-foreground">Alcanzan todas las asignaturas del curso, también las que se creen después.</p>
          <ul className="flex flex-col divide-y rounded-lg border">{delCurso.map(fila)}</ul>
        </div>
      )}

      {porAsignatura.length > 0 && (
        <div className="flex flex-col gap-3 rounded-tarjeta esmerilado p-4">
          <h3 className="font-medium">Por asignatura</h3>
          {porAsignatura.map((g) => (
            <div key={g.asignatura.id} className="flex flex-col gap-2">
              <h4 className="text-sm font-medium break-words">{g.asignatura.nombre}</h4>
              <ul className="flex flex-col divide-y rounded-lg border">{g.lista.map(fila)}</ul>
            </div>
          ))}
        </div>
      )}

      {historial.length > 0 && (
        <details className="rounded-tarjeta esmerilado p-4">
          <summary className="cursor-pointer rounded-sm text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            Historial de asignaciones finalizadas ({historial.length})
          </summary>
          <ul className="mt-3 flex flex-col divide-y rounded-lg border">{historial.map(fila)}</ul>
        </details>
      )}

      <Dialog open={abierto} onOpenChange={(o) => !o && cerrar()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" finalFocus={enfocarFinal}>
          {dialogo?.tipo === "asignar" && <DialogoAsignar key={ultimo?.n} cursoId={cursoId} asignaturas={asignaturas} tutores={tutores} candidatos={candidatos ?? []} truncado={candidatosTruncados} onCerrar={cerrar} />}
          {dialogo?.tipo === "cambiar" && <DialogoCambiar key={ultimo?.n} accion={dialogo.accion} asignacion={dialogo.asignacion} onCerrar={cerrar} />}
          {dialogo?.tipo === "reasignar" && <DialogoReasignar key={ultimo?.n} asignacion={dialogo.asignacion} candidatos={candidatos ?? []} truncado={candidatosTruncados} onCerrar={cerrar} />}
        </DialogContent>
      </Dialog>
    </section>
  )
}

function FilaAsignacion({
  a,
  gestion,
}: {
  a: AsignacionTutorApi
  gestion: { admiteCambios: boolean; abrir: (d: Dialogo) => (e: React.MouseEvent<HTMLElement>) => void } | null
}) {
  const nombre = nombreCompleto(a.tutor)
  return (
    <li className="flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium break-words">{nombre}</span>
        <ToneBadge tone={tonoEstadoAsignacion[a.estado]}>{etiquetaEstadoAsignacion[a.estado]}</ToneBadge>
        {a.tutor.estado !== "activo" && <ToneBadge tone="danger">Cuenta desactivada</ToneBadge>}
      </div>
      <a href={`mailto:${a.tutor.correo}`} className="flex w-fit max-w-full items-center gap-1.5 rounded-sm text-xs break-all text-muted-foreground underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
        <Mail className="size-3.5 shrink-0" aria-hidden />
        {a.tutor.correo}
      </a>
      <p className="text-xs break-words text-muted-foreground tabular-nums">
        {alcanceAsignacion(a)} · Desde {fechaInstante(a.fechaInicio)}
        {a.fechaFin && ` hasta ${fechaInstante(a.fechaFin)}`} · Asignado por {nombreCompleto(a.asignadoPor)}
      </p>
      {a.motivo && (
        <p className="text-xs break-words">
          <span className="text-muted-foreground">Motivo: </span>
          {a.motivo}
        </p>
      )}
      {gestion && esVigente(a) && (
        <div className="flex flex-wrap gap-2">
          {a.estado === "activa" && (
            <Button size="sm" variant="outline" disabled={!gestion.admiteCambios} aria-label={`Suspender la asignación de ${nombre}`} onClick={gestion.abrir({ tipo: "cambiar", accion: "suspender", asignacion: a })}>
              <Pause data-icon="inline-start" />
              Suspender
            </Button>
          )}
          {a.estado === "suspendida" && (
            <Button size="sm" variant="outline" disabled={!gestion.admiteCambios} aria-label={`Reactivar la asignación de ${nombre}`} onClick={gestion.abrir({ tipo: "cambiar", accion: "reactivar", asignacion: a })}>
              <Play data-icon="inline-start" />
              Reactivar
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={!gestion.admiteCambios} aria-label={`Reasignar la asignación de ${nombre}`} onClick={gestion.abrir({ tipo: "reasignar", asignacion: a })}>
            <Repeat data-icon="inline-start" />
            Reasignar
          </Button>
          <Button size="sm" variant="ghost" aria-label={`Finalizar la asignación de ${nombre}`} onClick={gestion.abrir({ tipo: "cambiar", accion: "finalizar", asignacion: a })}>
            <Square data-icon="inline-start" />
            Finalizar
          </Button>
        </div>
      )}
    </li>
  )
}

// ------------------------------------------------------------------ diálogos

function SelectorTutor({ id, etiqueta, candidatos, valor, setValor, truncado }: { id: string; etiqueta: string; candidatos: CandidatoTutorApi[]; valor: string; setValor: (v: string) => void; truncado?: boolean }) {
  const items = candidatos.map((c) => ({ value: c.id, label: `${c.nombre} · ${c.correo}` }))
  return (
    <Field>
      <FieldLabel id={`${id}-etiqueta`}>{etiqueta}</FieldLabel>
      <Select items={items} value={valor || null} onValueChange={(v) => setValor((v as string | null) ?? "")}>
        <SelectTrigger className="w-full" aria-labelledby={`${id}-etiqueta`}>
          <SelectValue placeholder="Elige un tutor" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {candidatos.length === 0 && <FieldDescription>No hay cuentas activas con el rol de tutor.</FieldDescription>}
      {truncado && <FieldDescription>Se muestran los primeros 100 tutores activos.</FieldDescription>}
    </Field>
  )
}

export function CampoMotivo({ id, valor, setValor, obligatorio }: { id: string; valor: string; setValor: (v: string) => void; obligatorio: boolean }) {
  return (
    <Field>
      <FieldLabel htmlFor={`${id}-motivo`}>{obligatorio ? "Motivo" : "Motivo (opcional)"}</FieldLabel>
      <Textarea id={`${id}-motivo`} value={valor} maxLength={500} required={obligatorio} aria-describedby={`${id}-motivo-ayuda`} onChange={(e) => setValor(e.target.value)} />
      <FieldDescription id={`${id}-motivo-ayuda`}>{obligatorio ? "De 3 a 500 caracteres. Queda en el historial y en la auditoría." : "Hasta 500 caracteres. Queda en el historial y en la auditoría."}</FieldDescription>
    </Field>
  )
}

function DialogoAsignar({ cursoId, asignaturas, tutores, candidatos, truncado, onCerrar }: {
  truncado?: boolean
  cursoId: string; asignaturas: { id: string; nombre: string }[]; tutores: AsignacionTutorApi[]; candidatos: CandidatoTutorApi[]; onCerrar: (huboCambio?: boolean) => void }) {
  const [tutorId, setTutorId] = useState("")
  const [alcance, setAlcance] = useState(CURSO_COMPLETO)
  const [motivo, setMotivo] = useState("")
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  const opciones = [{ value: CURSO_COMPLETO, label: "Curso completo" }, ...asignaturas.map((s) => ({ value: s.id, label: s.nombre }))]
  const redundante = alcance !== CURSO_COMPLETO && tutorId !== "" && yaCubiertoPorCursoCompleto(tutores, tutorId)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!tutorId) return
        enviar(() => asignarTutorAction(cursoId, { tutorId, asignaturaId: alcance === CURSO_COMPLETO ? null : alcance, motivo }), "Tutor asignado")
      }}
    >
      <DialogHeader>
        <DialogTitle>Asignar tutor</DialogTitle>
        <DialogDescription>Elige la cuenta y si atenderá el curso completo o una asignatura. Las fechas las registra el sistema.</DialogDescription>
      </DialogHeader>
      <SelectorTutor id="asignar-tutor" etiqueta="Tutor" candidatos={candidatos} valor={tutorId} setValor={setTutorId} truncado={truncado} />
      <Field>
        <FieldLabel id="asignar-alcance-etiqueta">Alcance</FieldLabel>
        <Select items={opciones} value={alcance} onValueChange={(v) => setAlcance((v as string | null) ?? CURSO_COMPLETO)}>
          <SelectTrigger className="w-full" aria-labelledby="asignar-alcance-etiqueta">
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
      {redundante && (
        <Alert>
          <Info />
          <AlertDescription>Este tutor ya atiende el curso completo, así que esta asignatura ya está cubierta. Puedes asignarla igualmente.</AlertDescription>
        </Alert>
      )}
      <CampoMotivo id="asignar" valor={motivo} setValor={setMotivo} obligatorio={false} />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={!tutorId} etiqueta="Asignar" onVolver={() => onCerrar(false)} />
    </form>
  )
}

function DialogoCambiar({ accion, asignacion, onCerrar }: { accion: AccionAsignacionTutor; asignacion: AsignacionTutorApi; onCerrar: (huboCambio?: boolean) => void }) {
  const [motivo, setMotivo] = useState("")
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  const texto = TEXTO_ACCION[accion]
  const invalido = motivo.trim().length < 3
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) enviar(() => cambiarAsignacionTutorAction(asignacion.id, accion, motivo), texto.exito)
      }}
    >
      <DialogHeader>
        <DialogTitle>{texto.titulo}</DialogTitle>
        <DialogDescription>
          {nombreCompleto(asignacion.tutor)} · {alcanceAsignacion(asignacion)}. {texto.ayuda}
        </DialogDescription>
      </DialogHeader>
      <CampoMotivo id="cambiar" valor={motivo} setValor={setMotivo} obligatorio />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta={texto.boton} destructivo={accion === "finalizar"} onVolver={() => onCerrar(false)} />
    </form>
  )
}

function DialogoReasignar({ asignacion, candidatos, truncado, onCerrar }: {
  truncado?: boolean
  asignacion: AsignacionTutorApi; candidatos: CandidatoTutorApi[]; onCerrar: (huboCambio?: boolean) => void }) {
  const [nuevo, setNuevo] = useState("")
  const [motivo, setMotivo] = useState("")
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  const invalido = !nuevo || motivo.trim().length < 3
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) enviar(() => reasignarTutorAction(asignacion.id, nuevo, motivo), "Asignación reasignada")
      }}
    >
      <DialogHeader>
        <DialogTitle>Reasignar a otro tutor</DialogTitle>
        <DialogDescription>
          Finaliza la asignación de {nombreCompleto(asignacion.tutor)} ({alcanceAsignacion(asignacion)}) y crea una nueva, activa, con el mismo alcance.
        </DialogDescription>
      </DialogHeader>
      <SelectorTutor id="reasignar-tutor" etiqueta="Nuevo tutor" candidatos={candidatos.filter((c) => c.id !== asignacion.tutor.id)} valor={nuevo} setValor={setNuevo} truncado={truncado} />
      <CampoMotivo id="reasignar" valor={motivo} setValor={setMotivo} obligatorio />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta="Reasignar" onVolver={() => onCerrar(false)} />
    </form>
  )
}
