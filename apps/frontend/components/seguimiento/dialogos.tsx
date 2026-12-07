"use client"

import { ZONA_HORARIA, ETIQUETA_ZONA } from "@/lib/config/region"
import { useId, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { anularRegistroAction, cambiarEstadoCompromisoAction, crearCompromisoAction, crearRegistroAction, type ResultadoAccion } from "@/lib/seguimiento/actions"
import {
  MAX_TEXTO,
  MEDIOS,
  RESULTADOS,
  TIPOS_REGISTRO,
  ahoraLocalEcuador,
  etiquetaEstadoCompromiso,
  etiquetaMedio,
  etiquetaResultado,
  etiquetaTipo,
  exigeMotivoEstado,
  formularioDesdeRegistro,
  formularioRegistroVacio,
  hoyEcuador,
  llevaMedioYResultado,
  registrosDeOrigen,
  validarAnulacion,
  validarCompromiso,
  validarEstado,
  validarRegistro,
  ESTADOS_NUEVOS,
  type CompromisoApi,
  type EstadoNuevoApi,
  type FormularioCompromiso,
  type FormularioRegistro,
  type RegistroApi,
  type TipoRegistroApi,
} from "@/lib/seguimiento/tipos"

const NINGUNA = "__ninguna__"
export interface OpcionAsignatura {
  id: string
  nombre: string
}

/** Cierra el diálogo (avisando con `true` que hubo cambio) y refresca los datos al terminar bien; si falla, deja el error a la vista (role="alert"). */
function useEnvio(onClose: (huboCambio?: boolean) => void, exito: string) {
  const router = useRouter()
  const [pendiente, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  function enviar(operacion: () => Promise<ResultadoAccion>) {
    setError(null)
    startTransition(async () => {
      const r = await operacion()
      if (r.ok) {
        toast.success(exito)
        onClose(true)
        router.refresh()
      } else setError(r.mensaje)
    })
  }
  return { pendiente, error, enviar }
}

function Marco({ titulo, descripcion, pendiente, onClose, finalFocus, children }: { titulo: string; descripcion: string; pendiente: boolean; onClose: () => void; finalFocus?: () => HTMLElement | null | undefined; children: React.ReactNode }) {
  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{descripcion}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

function Pie({ pendiente, etiqueta, enCurso }: { pendiente: boolean; etiqueta: string; enCurso: string }) {
  return (
    <DialogFooter>
      <DialogClose render={<Button type="button" variant="outline" className="min-h-11" disabled={pendiente} />}>Cancelar</DialogClose>
      <Button type="submit" className="min-h-11" disabled={pendiente}>
        {pendiente ? enCurso : etiqueta}
      </Button>
    </DialogFooter>
  )
}

/** Un solo anuncio: `role="alert"` ya es una región viva asertiva, así que no va dentro de otro aria-live. */
const Alerta = ({ error }: { error: string | null }) =>
  error ? (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null

function Opciones({ id, etiquetaId, items, valor, onChange }: { id: string; etiquetaId: string; items: { value: string; label: string }[]; valor: string; onChange: (v: string) => void }) {
  return (
    <Select items={items} value={valor} onValueChange={(v) => onChange((v as string) ?? "")}>
      <SelectTrigger id={id} className="min-h-11 w-full" aria-labelledby={etiquetaId}>
        <SelectValue />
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
  )
}

/** Campos del registro: medio y resultado solo aparecen en el contacto de tutoría (D-279). */
export function CamposRegistro({ valor, onChange, asignaturas, intentado, prefijo }: { valor: FormularioRegistro; onChange: (v: FormularioRegistro) => void; asignaturas: OpcionAsignatura[]; intentado: boolean; prefijo: string }) {
  const error = intentado ? validarRegistro(valor) : null
  const errDe = (campo: string) => (error?.campo === campo ? error.mensaje : null)
  const set = (parcial: Partial<FormularioRegistro>) => onChange({ ...valor, ...parcial })
  const tipos = TIPOS_REGISTRO.map((t) => ({ value: t, label: etiquetaTipo[t] }))
  const medios = [{ value: "", label: "Elige el medio" }, ...MEDIOS.map((m) => ({ value: m, label: etiquetaMedio[m] }))]
  const resultados = [{ value: "", label: "Elige el resultado" }, ...RESULTADOS.map((m) => ({ value: m, label: etiquetaResultado[m] }))]
  const opcionesAsignatura = [{ value: NINGUNA, label: "Sin asignatura" }, ...asignaturas.map((a) => ({ value: a.id, label: a.nombre }))]
  return (
    <>
      <Field>
        <FieldLabel id={`${prefijo}-tipo-et`}>Tipo de registro</FieldLabel>
        <Opciones id={`${prefijo}-tipo`} etiquetaId={`${prefijo}-tipo-et`} items={tipos} valor={valor.tipo} onChange={(v) => set({ tipo: v as TipoRegistroApi, ...(!llevaMedioYResultado(v as TipoRegistroApi) && { medio: "", resultado: "" }) })} />
        {valor.tipo === "observacion" && <FieldDescription>Las observaciones son internas: el estudiante no las ve.</FieldDescription>}
      </Field>
      {llevaMedioYResultado(valor.tipo) && (
        <>
          <Field data-invalid={errDe("medio") ? true : undefined}>
            <FieldLabel id={`${prefijo}-medio-et`}>Medio</FieldLabel>
            <Opciones id={`${prefijo}-medio`} etiquetaId={`${prefijo}-medio-et`} items={medios} valor={valor.medio} onChange={(v) => set({ medio: v })} />
            {errDe("medio") && <FieldError>{errDe("medio")}</FieldError>}
          </Field>
          <Field data-invalid={errDe("resultado") ? true : undefined}>
            <FieldLabel id={`${prefijo}-resultado-et`}>Resultado</FieldLabel>
            <Opciones id={`${prefijo}-resultado`} etiquetaId={`${prefijo}-resultado-et`} items={resultados} valor={valor.resultado} onChange={(v) => set({ resultado: v })} />
            {errDe("resultado") && <FieldError>{errDe("resultado")}</FieldError>}
          </Field>
        </>
      )}
      <Field data-invalid={errDe("fechaContacto") ? true : undefined}>
        <FieldLabel htmlFor={`${prefijo}-fecha`}>Fecha y hora del contacto</FieldLabel>
        <Input id={`${prefijo}-fecha`} type="datetime-local" className="h-11" value={valor.fechaContacto} max={ahoraLocalEcuador()} required aria-invalid={errDe("fechaContacto") ? true : undefined} aria-describedby={`${prefijo}-fecha-ayuda`} onChange={(e) => set({ fechaContacto: e.target.value })} />
        {errDe("fechaContacto") ? <FieldError id={`${prefijo}-fecha-ayuda`}>{errDe("fechaContacto")}</FieldError> : <FieldDescription id={`${prefijo}-fecha-ayuda`}>Se usa {ETIQUETA_ZONA} ({ZONA_HORARIA}). No puede ser futura.</FieldDescription>}
      </Field>
      {asignaturas.length > 0 && (
        <Field>
          <FieldLabel id={`${prefijo}-asig-et`}>Asignatura (opcional)</FieldLabel>
          <Opciones id={`${prefijo}-asig`} etiquetaId={`${prefijo}-asig-et`} items={opcionesAsignatura} valor={valor.asignaturaId || NINGUNA} onChange={(v) => set({ asignaturaId: v === NINGUNA ? "" : v })} />
        </Field>
      )}
      <Field data-invalid={errDe("descripcion") ? true : undefined}>
        <FieldLabel htmlFor={`${prefijo}-desc`}>Descripción</FieldLabel>
        <Textarea id={`${prefijo}-desc`} rows={4} maxLength={MAX_TEXTO} value={valor.descripcion} aria-invalid={errDe("descripcion") ? true : undefined} aria-describedby={errDe("descripcion") ? `${prefijo}-desc-error` : undefined} onChange={(e) => set({ descripcion: e.target.value })} />
        {errDe("descripcion") && <FieldError id={`${prefijo}-desc-error`}>{errDe("descripcion")}</FieldError>}
      </Field>
    </>
  )
}

export function DialogoRegistro({ matriculaId, asignaturas, onClose, finalFocus }: { matriculaId: string; asignaturas: OpcionAsignatura[]; onClose: (huboCambio?: boolean) => void; finalFocus?: () => HTMLElement | null | undefined }) {
  const prefijo = useId()
  const [f, setF] = useState<FormularioRegistro>(() => formularioRegistroVacio())
  const [intentado, setIntentado] = useState(false)
  const { pendiente, error, enviar } = useEnvio(onClose, "Registro guardado")
  function guardar(e: React.FormEvent) {
    e.preventDefault()
    setIntentado(true)
    if (validarRegistro(f)) return
    enviar(() => crearRegistroAction(matriculaId, f))
  }
  return (
    <Marco titulo="Nuevo registro" descripcion="Queda en la bitácora del estudiante. No se edita: si hay un error, se anula y se registra de nuevo." pendiente={pendiente} onClose={onClose} finalFocus={finalFocus}>
      <form className="flex flex-col gap-4" onSubmit={guardar} noValidate>
        <CamposRegistro valor={f} onChange={setF} asignaturas={asignaturas} intentado={intentado} prefijo={prefijo} />
        <Alerta error={error} />
        <Pie pendiente={pendiente} etiqueta="Guardar registro" enCurso="Guardando…" />
      </form>
    </Marco>
  )
}

export function DialogoCompromiso({ matriculaId, registros, onClose, finalFocus }: { matriculaId: string; registros: RegistroApi[]; onClose: (huboCambio?: boolean) => void; finalFocus?: () => HTMLElement | null | undefined }) {
  const prefijo = useId()
  const [f, setF] = useState<FormularioCompromiso>({ descripcion: "", fechaLimite: "", registroId: "" })
  const [intentado, setIntentado] = useState(false)
  const { pendiente, error, enviar } = useEnvio(onClose, "Compromiso guardado")
  const e = intentado ? validarCompromiso(f) : null
  const errDe = (campo: string) => (e?.campo === campo ? e.mensaje : null)
  const origen = [{ value: NINGUNA, label: "Sin registro de origen" }, ...registrosDeOrigen(registros).map((r) => ({ value: r.id, label: `${etiquetaTipo[r.tipo]} · ${r.fechaContacto.texto}` }))]
  function guardar(ev: React.FormEvent) {
    ev.preventDefault()
    setIntentado(true)
    if (validarCompromiso(f)) return
    enviar(() => crearCompromisoAction(matriculaId, f))
  }
  return (
    <Marco titulo="Nuevo compromiso" descripcion={`Un acuerdo con fecha límite. Vence al terminar ese día, ${ETIQUETA_ZONA}.`} pendiente={pendiente} onClose={onClose} finalFocus={finalFocus}>
      <form className="flex flex-col gap-4" onSubmit={guardar} noValidate>
        <Field data-invalid={errDe("descripcion") ? true : undefined}>
          <FieldLabel htmlFor={`${prefijo}-desc`}>Descripción</FieldLabel>
          <Textarea id={`${prefijo}-desc`} rows={3} maxLength={MAX_TEXTO} value={f.descripcion} aria-invalid={errDe("descripcion") ? true : undefined} aria-describedby={errDe("descripcion") ? `${prefijo}-desc-error` : undefined} onChange={(ev) => setF({ ...f, descripcion: ev.target.value })} />
          {errDe("descripcion") && <FieldError id={`${prefijo}-desc-error`}>{errDe("descripcion")}</FieldError>}
        </Field>
        <Field data-invalid={errDe("fechaLimite") ? true : undefined}>
          <FieldLabel htmlFor={`${prefijo}-fecha`}>Fecha límite</FieldLabel>
          <Input id={`${prefijo}-fecha`} type="date" className="h-11" min={hoyEcuador()} value={f.fechaLimite} required aria-invalid={errDe("fechaLimite") ? true : undefined} aria-describedby={`${prefijo}-fecha-ayuda`} onChange={(ev) => setF({ ...f, fechaLimite: ev.target.value })} />
          {errDe("fechaLimite") ? <FieldError id={`${prefijo}-fecha-ayuda`}>{errDe("fechaLimite")}</FieldError> : <FieldDescription id={`${prefijo}-fecha-ayuda`}>Desde hoy en adelante.</FieldDescription>}
        </Field>
        {origen.length > 1 && (
          <Field>
            <FieldLabel id={`${prefijo}-reg-et`}>Registro de origen (opcional)</FieldLabel>
            <Opciones id={`${prefijo}-reg`} etiquetaId={`${prefijo}-reg-et`} items={origen} valor={f.registroId || NINGUNA} onChange={(v) => setF({ ...f, registroId: v === NINGUNA ? "" : v })} />
          </Field>
        )}
        <Alerta error={error} />
        <Pie pendiente={pendiente} etiqueta="Guardar compromiso" enCurso="Guardando…" />
      </form>
    </Marco>
  )
}

export function DialogoEstado({ matriculaId, compromiso, onClose, finalFocus }: { matriculaId: string; compromiso: CompromisoApi; onClose: (huboCambio?: boolean) => void; finalFocus?: () => HTMLElement | null | undefined }) {
  const prefijo = useId()
  const [estado, setEstado] = useState<EstadoNuevoApi>("cumplido")
  const [motivo, setMotivo] = useState("")
  const [intentado, setIntentado] = useState(false)
  const { pendiente, error, enviar } = useEnvio(onClose, "Estado actualizado")
  const e = intentado ? validarEstado(estado, motivo) : null
  const exige = exigeMotivoEstado(estado)
  const items = ESTADOS_NUEVOS.map((v) => ({ value: v, label: etiquetaEstadoCompromiso[v] }))
  function guardar(ev: React.FormEvent) {
    ev.preventDefault()
    setIntentado(true)
    if (validarEstado(estado, motivo)) return
    enviar(() => cambiarEstadoCompromisoAction(matriculaId, compromiso.id, estado, motivo))
  }
  return (
    <Marco titulo="Cambiar el estado" descripcion={`«${compromiso.descripcion.slice(0, 120)}${compromiso.descripcion.length > 120 ? "…" : ""}». El cambio no se deshace.`} pendiente={pendiente} onClose={onClose} finalFocus={finalFocus}>
      <form className="flex flex-col gap-4" onSubmit={guardar} noValidate>
        <Field>
          <FieldLabel id={`${prefijo}-estado-et`}>Nuevo estado</FieldLabel>
          <Opciones id={`${prefijo}-estado`} etiquetaId={`${prefijo}-estado-et`} items={items} valor={estado} onChange={(v) => setEstado(v as EstadoNuevoApi)} />
        </Field>
        <Field data-invalid={e?.campo === "motivo" ? true : undefined}>
          <FieldLabel htmlFor={`${prefijo}-motivo`}>Motivo{exige ? "" : " (opcional)"}</FieldLabel>
          <Textarea id={`${prefijo}-motivo`} rows={3} maxLength={MAX_TEXTO} value={motivo} aria-invalid={e?.campo === "motivo" ? true : undefined} aria-describedby={`${prefijo}-motivo-ayuda`} onChange={(ev) => setMotivo(ev.target.value)} />
          {e?.campo === "motivo" ? <FieldError id={`${prefijo}-motivo-ayuda`}>{e.mensaje}</FieldError> : <FieldDescription id={`${prefijo}-motivo-ayuda`}>{exige ? "Obligatorio para No cumplido y Cancelado." : "Queda en el historial del compromiso."}</FieldDescription>}
        </Field>
        <Alerta error={error} />
        <Pie pendiente={pendiente} etiqueta="Cambiar estado" enCurso="Guardando…" />
      </form>
    </Marco>
  )
}

export function DialogoAnular({ matriculaId, registro, asignaturas, onClose, finalFocus }: { matriculaId: string; registro: RegistroApi; asignaturas: OpcionAsignatura[]; onClose: (huboCambio?: boolean) => void; finalFocus?: () => HTMLElement | null | undefined }) {
  const prefijo = useId()
  const [motivo, setMotivo] = useState("")
  const [conReemplazo, setConReemplazo] = useState(false)
  const [reemplazo, setReemplazo] = useState<FormularioRegistro>(() => formularioDesdeRegistro(registro))
  const [intentado, setIntentado] = useState(false)
  const { pendiente, error, enviar } = useEnvio(onClose, conReemplazo ? "Registro anulado y reemplazado" : "Registro anulado")
  const e = intentado ? validarAnulacion(motivo, conReemplazo ? reemplazo : null) : null
  function guardar(ev: React.FormEvent) {
    ev.preventDefault()
    setIntentado(true)
    if (validarAnulacion(motivo, conReemplazo ? reemplazo : null)) return
    enviar(() => anularRegistroAction(matriculaId, registro.id, motivo, conReemplazo ? reemplazo : null))
  }
  return (
    <Marco titulo="Anular el registro" descripcion={`${etiquetaTipo[registro.tipo]} del ${registro.fechaContacto.texto}. No se borra: queda tachado con su motivo.`} pendiente={pendiente} onClose={onClose} finalFocus={finalFocus}>
      <form className="flex flex-col gap-4" onSubmit={guardar} noValidate>
        <Field data-invalid={e?.campo === "motivo" ? true : undefined}>
          <FieldLabel htmlFor={`${prefijo}-motivo`}>Motivo de la anulación</FieldLabel>
          <Textarea id={`${prefijo}-motivo`} rows={3} maxLength={MAX_TEXTO} value={motivo} aria-invalid={e?.campo === "motivo" ? true : undefined} aria-describedby={e?.campo === "motivo" ? `${prefijo}-motivo-error` : undefined} onChange={(ev) => setMotivo(ev.target.value)} />
          {e?.campo === "motivo" && <FieldError id={`${prefijo}-motivo-error`}>{e.mensaje}</FieldError>}
        </Field>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-5" checked={conReemplazo} onChange={(ev) => setConReemplazo(ev.target.checked)} />
          Registrar el contacto corregido a la vez
        </label>
        {conReemplazo && <CamposRegistro valor={reemplazo} onChange={setReemplazo} asignaturas={asignaturas} intentado={intentado} prefijo={`${prefijo}-r`} />}
        <Alerta error={error} />
        <Pie pendiente={pendiente} etiqueta="Anular registro" enCurso="Anulando…" />
      </form>
    </Marco>
  )
}
