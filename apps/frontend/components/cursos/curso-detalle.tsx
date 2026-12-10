"use client"

import { useRef, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Ban, FolderTree, Info, Loader2, MoveRight, Pencil, Plus, Scale, Trash2 } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import {
  crearAsignaturaAction,
  crearModuloAction,
  editarAsignaturaAction,
  editarCursoAction,
  editarModuloAction,
  quitarAsignaturaAction,
  quitarModuloAction,
  type ResultadoAccion,
} from "@/lib/cursos/actions"
import { SIN_MODULO, fechaDiaLegible, permisosEstructura, type AsignaturaApi, type CursoVistaApi, type ModuloApi } from "@/lib/cursos/tipos"

type Dialogo =
  | { tipo: "curso" }
  | { tipo: "modulo"; modulo?: ModuloApi }
  | { tipo: "asignatura"; asignatura?: AsignaturaApi; moduloId?: string | null }
  | { tipo: "mover"; asignatura: AsignaturaApi }
  | { tipo: "quitar-modulo"; modulo: ModuloApi }
  | { tipo: "quitar-asignatura"; asignatura: AsignaturaApi }

const ERROR_RED = "No se pudo conectar con el servidor. Inténtalo de nuevo."
const ORDEN_MAXIMO = 100_000

/** Detalle de un curso (§9): datos, estado y estructura de módulos y asignaturas, editable según D-080. */
/** `verPlan`: enlace al plan de calificación de cada asignatura; solo el administrador (P4: el coordinador no entra). */
export function CursoDetalle({ curso, verPlan = false }: { curso: CursoVistaApi; verPlan?: boolean }) {
  const [dialogo, setDialogo] = useState<Dialogo | null>(null)
  const permisos = permisosEstructura(curso.edicion)
  // Al cerrar un diálogo el foco vuelve al botón que lo abrió; si el elemento desapareció, va al encabezado de la estructura.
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
    setDialogo(d)
  }
  const cerrar = (elementoQuitado = false) => {
    volverAlEncabezado.current = elementoQuitado
    setDialogo(null)
  }
  const totalAsignaturas = curso.modulos.reduce((n, m) => n + m.asignaturas.length, curso.asignaturasDirectas.length)
  const vacia = curso.modulos.length === 0 && totalAsignaturas === 0

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="text-2xl font-semibold tracking-tight text-balance break-words">{curso.nombre}</h1>
              <p className="text-sm break-words text-muted-foreground">{curso.programa.nombre}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <EstadoCursoBadge estado={curso.estado} etiqueta={curso.estadoEtiqueta} />
              <Button variant="outline" size="sm" disabled={!permisos.editar} onClick={abrir({ tipo: "curso" })}>
                <Pencil data-icon="inline-start" />
                Editar curso
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Dato etiqueta="Convocatoria" valor={curso.convocatoria.nombre} />
            <Dato etiqueta="Período" valor={curso.periodo.nombre} />
            <Dato etiqueta="Inicio" valor={curso.fechaInicio ? fechaDiaLegible(curso.fechaInicio) : "Sin definir"} />
            <Dato etiqueta="Fin" valor={curso.fechaFin ? fechaDiaLegible(curso.fechaFin) : "Sin definir"} />
          </dl>
          <p className="text-sm break-words">{curso.descripcion ?? <span className="text-muted-foreground">Sin descripción.</span>}</p>
        </CardContent>
      </Card>

      {curso.edicion === "parcial" && (
        <Alert>
          <Info />
          <AlertTitle>Curso en curso: edición parcial</AlertTitle>
          <AlertDescription>
            Puedes crear módulos y asignaturas y editar su nombre, descripción y orden. No se pueden quitar ni mover a otro módulo.
          </AlertDescription>
        </Alert>
      )}
      {curso.edicion === "lectura" && (
        <Alert>
          <Ban />
          <AlertTitle>Estructura de solo lectura</AlertTitle>
          <AlertDescription>Con el curso en estado «{curso.estadoEtiqueta}» no se puede cambiar el curso, sus módulos ni sus asignaturas.</AlertDescription>
        </Alert>
      )}

      <section aria-labelledby="titulo-estructura" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="titulo-estructura" ref={encabezado} tabIndex={-1} className="text-lg font-semibold tracking-tight outline-none">
            Estructura del curso
          </h2>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!permisos.crear} onClick={abrir({ tipo: "modulo" })}>
              <Plus data-icon="inline-start" />
              Nuevo módulo
            </Button>
            <Button size="sm" variant="outline" disabled={!permisos.crear} onClick={abrir({ tipo: "asignatura" })}>
              <Plus data-icon="inline-start" />
              Nueva asignatura
            </Button>
          </div>
        </div>

        {vacia && (
          <p className="flex items-center gap-2 rounded-tarjeta border border-dashed p-4 text-sm text-muted-foreground">
            <FolderTree className="size-4 shrink-0" aria-hidden />
            Este curso todavía no tiene módulos ni asignaturas.
          </p>
        )}

        {curso.modulos.length > 0 && (
          <ul className="flex flex-col gap-4">
            {curso.modulos.map((m) => (
              <li key={m.id} className="flex flex-col gap-3 rounded-tarjeta esmerilado p-4">
                <div className="flex flex-col gap-2">
                  <h3 className="font-medium break-words">
                    {m.nombre} <span className="text-xs font-normal text-muted-foreground">· Módulo · orden {m.orden}</span>
                  </h3>
                  {m.descripcion && <p className="text-sm break-words text-muted-foreground">{m.descripcion}</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={!permisos.editar} aria-label={`Editar el módulo ${m.nombre}`} onClick={abrir({ tipo: "modulo", modulo: m })}>
                      <Pencil data-icon="inline-start" />
                      Editar
                    </Button>
                    <Button size="sm" variant="outline" disabled={!permisos.crear} aria-label={`Añadir una asignatura al módulo ${m.nombre}`} onClick={abrir({ tipo: "asignatura", moduloId: m.id })}>
                      <Plus data-icon="inline-start" />
                      Asignatura
                    </Button>
                    <Button size="sm" variant="ghost" disabled={!permisos.quitarOMover} aria-label={`Quitar el módulo ${m.nombre}`} onClick={abrir({ tipo: "quitar-modulo", modulo: m })}>
                      <Trash2 data-icon="inline-start" />
                      Quitar
                    </Button>
                  </div>
                </div>
                {m.asignaturas.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Este módulo no tiene asignaturas.</p>
                ) : (
                  <ListaAsignaturas asignaturas={m.asignaturas} permisos={permisos} abrir={abrir} mostrarPlan={verPlan} />
                )}
              </li>
            ))}
          </ul>
        )}

        {curso.asignaturasDirectas.length > 0 && (
          <div className="flex flex-col gap-3 rounded-tarjeta esmerilado p-4">
            <h3 className="font-medium">Asignaturas directas del curso</h3>
            <p className="text-xs text-muted-foreground">No pertenecen a ningún módulo.</p>
            <ListaAsignaturas asignaturas={curso.asignaturasDirectas} permisos={permisos} abrir={abrir} mostrarPlan={verPlan} />
          </div>
        )}
      </section>

      <Dialog open={dialogo !== null} onOpenChange={(o) => !o && cerrar()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" finalFocus={enfocarFinal}>
          {dialogo?.tipo === "curso" && <DialogoCurso curso={curso} onCerrar={() => cerrar()} />}
          {dialogo?.tipo === "modulo" && <DialogoModulo key={dialogo.modulo?.id ?? "nuevo"} cursoId={curso.id} modulo={dialogo.modulo} onCerrar={() => cerrar()} />}
          {dialogo?.tipo === "asignatura" && (
            <DialogoAsignatura key={dialogo.asignatura?.id ?? "nueva"} curso={curso} asignatura={dialogo.asignatura} moduloInicial={dialogo.moduloId ?? null} onCerrar={() => cerrar()} />
          )}
          {dialogo?.tipo === "mover" && <DialogoMover key={dialogo.asignatura.id} curso={curso} asignatura={dialogo.asignatura} onCerrar={() => cerrar()} />}
          {dialogo?.tipo === "quitar-modulo" && (
            <DialogoQuitar
              key={dialogo.modulo.id}
              titulo="Quitar el módulo"
              descripcion={`«${dialogo.modulo.nombre}». Solo se puede quitar un módulo sin asignaturas: si tiene, muévelas o quítalas antes. Esta acción no se puede deshacer.`}
              accion={() => quitarModuloAction(dialogo.modulo.id)}
              exito="Módulo quitado"
              onCerrar={cerrar}
            />
          )}
          {dialogo?.tipo === "quitar-asignatura" && (
            <DialogoQuitar
              key={dialogo.asignatura.id}
              titulo="Quitar la asignatura"
              descripcion={`«${dialogo.asignatura.nombre}». Esta acción no se puede deshacer.`}
              accion={() => quitarAsignaturaAction(dialogo.asignatura.id)}
              exito="Asignatura quitada"
              onCerrar={cerrar}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ListaAsignaturas({
  asignaturas,
  permisos,
  abrir,
  mostrarPlan,
}: {
  asignaturas: AsignaturaApi[]
  permisos: ReturnType<typeof permisosEstructura>
  abrir: (d: Dialogo) => (e: React.MouseEvent<HTMLElement>) => void
  mostrarPlan: boolean
}) {
  return (
    <ul className="flex flex-col divide-y rounded-lg border">
      {asignaturas.map((a) => (
        <li key={a.id} className="flex flex-col gap-2 p-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium break-words">
              {a.nombre} <span className="text-xs font-normal text-muted-foreground">· orden {a.orden}</span>
            </span>
            {a.descripcion && <span className="text-xs break-words text-muted-foreground">{a.descripcion}</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {mostrarPlan && (
              <Button size="sm" variant="outline" className="min-h-11 sm:min-h-0" aria-label={`Plan de calificación de la asignatura ${a.nombre}`} render={<Link href={`/calificaciones/asignaturas/${encodeURIComponent(a.id)}`} />}>
                <Scale data-icon="inline-start" />
                Plan de calificación
              </Button>
            )}
            <Button size="sm" variant="outline" disabled={!permisos.editar} aria-label={`Editar la asignatura ${a.nombre}`} onClick={abrir({ tipo: "asignatura", asignatura: a })}>
              <Pencil data-icon="inline-start" />
              Editar
            </Button>
            <Button size="sm" variant="outline" disabled={!permisos.quitarOMover} aria-label={`Mover la asignatura ${a.nombre}`} onClick={abrir({ tipo: "mover", asignatura: a })}>
              <MoveRight data-icon="inline-start" />
              Mover
            </Button>
            <Button size="sm" variant="ghost" disabled={!permisos.quitarOMover} aria-label={`Quitar la asignatura ${a.nombre}`} onClick={abrir({ tipo: "quitar-asignatura", asignatura: a })}>
              <Trash2 data-icon="inline-start" />
              Quitar
            </Button>
          </div>
        </li>
      ))}
    </ul>
  )
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm font-medium break-words tabular-nums">{valor}</dd>
    </div>
  )
}

// ------------------------------------------------------------------ diálogos

/** Envío común: muestra el error traducido dentro del diálogo y refresca la página al terminar. */
export function useEnvio(onListo: () => void) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pendiente, startTransition] = useTransition()
  function enviar(accion: () => Promise<ResultadoAccion>, exito: string) {
    setError(null)
    startTransition(async () => {
      let r: ResultadoAccion
      try {
        r = await accion()
      } catch {
        r = { ok: false, mensaje: ERROR_RED }
      }
      if (r.ok) {
        toast.success(exito)
        onListo()
        router.refresh()
      } else {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
      }
    })
  }
  return { error, pendiente, enviar }
}

export function ErrorForm({ mensaje }: { mensaje: string | null }) {
  if (!mensaje) return null
  return (
    <Alert variant="destructive" role="alert">
      <AlertDescription>{mensaje}</AlertDescription>
    </Alert>
  )
}

export function Pie({ pendiente, deshabilitado, etiqueta, onVolver, destructivo }: { pendiente: boolean; deshabilitado?: boolean; etiqueta: string; onVolver: () => void; destructivo?: boolean }) {
  return (
    <DialogFooter>
      <Button type="button" variant="ghost" onClick={onVolver}>
        Volver
      </Button>
      <Button type="submit" variant={destructivo ? "destructive" : "default"} disabled={pendiente || deshabilitado}>
        {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
        {etiqueta}
      </Button>
    </DialogFooter>
  )
}

function CamposTexto({ id, nombre, setNombre, descripcion, setDescripcion, error }: { id: string; nombre: string; setNombre: (v: string) => void; descripcion: string; setDescripcion: (v: string) => void; error: boolean }) {
  return (
    <>
      <Field>
        <FieldLabel htmlFor={`${id}-nombre`}>Nombre</FieldLabel>
        <Input id={`${id}-nombre`} value={nombre} maxLength={200} required aria-invalid={error ? true : undefined} onChange={(e) => setNombre(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-descripcion`}>Descripción (opcional)</FieldLabel>
        <Textarea id={`${id}-descripcion`} value={descripcion} maxLength={2000} onChange={(e) => setDescripcion(e.target.value)} />
      </Field>
    </>
  )
}

function CampoOrden({ id, valor, setValor, ayuda }: { id: string; valor: string; setValor: (v: string) => void; ayuda: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={`${id}-orden`}>Orden (opcional)</FieldLabel>
      <Input id={`${id}-orden`} type="number" inputMode="numeric" min={0} max={ORDEN_MAXIMO} step={1} value={valor} aria-describedby={`${id}-orden-ayuda`} onChange={(e) => setValor(e.target.value)} />
      <FieldDescription id={`${id}-orden-ayuda`}>{ayuda}</FieldDescription>
    </Field>
  )
}

/** Vacío = sin cambio (undefined); fuera de rango o decimal = inválido (null). */
function leerOrden(texto: string): number | undefined | null {
  if (texto.trim() === "") return undefined
  const n = Number(texto)
  return Number.isInteger(n) && n >= 0 && n <= ORDEN_MAXIMO ? n : null
}

function DialogoCurso({ curso, onCerrar }: { curso: CursoVistaApi; onCerrar: () => void }) {
  const [nombre, setNombre] = useState(curso.nombre)
  const [descripcion, setDescripcion] = useState(curso.descripcion ?? "")
  const { error, pendiente, enviar } = useEnvio(onCerrar)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (nombre.trim()) enviar(() => editarCursoAction(curso.id, { nombre, descripcion }), "Curso actualizado")
      }}
    >
      <DialogHeader>
        <DialogTitle>Editar el curso</DialogTitle>
        <DialogDescription>Nombre y descripción del curso. Las fechas y el estado vienen de su convocatoria.</DialogDescription>
      </DialogHeader>
      <CamposTexto id="curso" nombre={nombre} setNombre={setNombre} descripcion={descripcion} setDescripcion={setDescripcion} error={Boolean(error)} />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={!nombre.trim()} etiqueta="Guardar cambios" onVolver={onCerrar} />
    </form>
  )
}

function DialogoModulo({ cursoId, modulo, onCerrar }: { cursoId: string; modulo?: ModuloApi; onCerrar: () => void }) {
  const [nombre, setNombre] = useState(modulo?.nombre ?? "")
  const [descripcion, setDescripcion] = useState(modulo?.descripcion ?? "")
  const [orden, setOrden] = useState(modulo ? String(modulo.orden) : "")
  const { error, pendiente, enviar } = useEnvio(onCerrar)
  const ordenLeido = leerOrden(orden)
  const invalido = !nombre.trim() || ordenLeido === null
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (invalido) return
        const datos = { nombre, descripcion, orden: ordenLeido }
        enviar(() => (modulo ? editarModuloAction(modulo.id, datos) : crearModuloAction(cursoId, datos)), modulo ? "Módulo actualizado" : "Módulo creado")
      }}
    >
      <DialogHeader>
        <DialogTitle>{modulo ? "Editar el módulo" : "Nuevo módulo"}</DialogTitle>
        <DialogDescription>Un módulo agrupa asignaturas. El nombre no se puede repetir dentro del curso.</DialogDescription>
      </DialogHeader>
      <CamposTexto id="modulo" nombre={nombre} setNombre={setNombre} descripcion={descripcion} setDescripcion={setDescripcion} error={Boolean(error)} />
      <CampoOrden id="modulo" valor={orden} setValor={setOrden} ayuda={modulo ? "Número entero de 0 a 100 000." : "Si lo dejas vacío, va al final."} />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta={modulo ? "Guardar cambios" : "Crear módulo"} onVolver={onCerrar} />
    </form>
  )
}

function SelectorModulo({ curso, id, valor, setValor }: { curso: CursoVistaApi; id: string; valor: string; setValor: (v: string) => void }) {
  const items = [{ value: SIN_MODULO, label: "Sin módulo (directa del curso)" }, ...curso.modulos.map((m) => ({ value: m.id, label: m.nombre }))]
  return (
    <Field>
      <FieldLabel id={`${id}-modulo-etiqueta`}>Módulo</FieldLabel>
      <Select items={items} value={valor} onValueChange={(v) => setValor((v as string) ?? SIN_MODULO)}>
        <SelectTrigger className="w-full" aria-labelledby={`${id}-modulo-etiqueta`}>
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
    </Field>
  )
}

function DialogoAsignatura({ curso, asignatura, moduloInicial, onCerrar }: { curso: CursoVistaApi; asignatura?: AsignaturaApi; moduloInicial: string | null; onCerrar: () => void }) {
  const [nombre, setNombre] = useState(asignatura?.nombre ?? "")
  const [descripcion, setDescripcion] = useState(asignatura?.descripcion ?? "")
  const [orden, setOrden] = useState(asignatura ? String(asignatura.orden) : "")
  const [modulo, setModulo] = useState(moduloInicial ?? SIN_MODULO)
  const { error, pendiente, enviar } = useEnvio(onCerrar)
  const ordenLeido = leerOrden(orden)
  const invalido = !nombre.trim() || ordenLeido === null
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (invalido) return
        // Al editar no se cambia de módulo: para eso está «Mover» (moduloId ausente = no cambia).
        const datos = { nombre, descripcion, orden: ordenLeido }
        enviar(
          () => (asignatura ? editarAsignaturaAction(asignatura.id, datos) : crearAsignaturaAction(curso.id, { ...datos, moduloId: modulo === SIN_MODULO ? null : modulo })),
          asignatura ? "Asignatura actualizada" : "Asignatura creada",
        )
      }}
    >
      <DialogHeader>
        <DialogTitle>{asignatura ? "Editar la asignatura" : "Nueva asignatura"}</DialogTitle>
        <DialogDescription>El nombre no se puede repetir dentro del curso.</DialogDescription>
      </DialogHeader>
      <CamposTexto id="asignatura" nombre={nombre} setNombre={setNombre} descripcion={descripcion} setDescripcion={setDescripcion} error={Boolean(error)} />
      {!asignatura && <SelectorModulo curso={curso} id="asignatura" valor={modulo} setValor={setModulo} />}
      <CampoOrden id="asignatura" valor={orden} setValor={setOrden} ayuda={asignatura ? "Número entero de 0 a 100 000." : "Si lo dejas vacío, va al final."} />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta={asignatura ? "Guardar cambios" : "Crear asignatura"} onVolver={onCerrar} />
    </form>
  )
}

function DialogoMover({ curso, asignatura, onCerrar }: { curso: CursoVistaApi; asignatura: AsignaturaApi; onCerrar: () => void }) {
  const [modulo, setModulo] = useState(asignatura.moduloId ?? SIN_MODULO)
  const { error, pendiente, enviar } = useEnvio(onCerrar)
  const sinCambio = modulo === (asignatura.moduloId ?? SIN_MODULO)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (sinCambio) return
        enviar(
          () => editarAsignaturaAction(asignatura.id, { nombre: asignatura.nombre, descripcion: asignatura.descripcion, moduloId: modulo === SIN_MODULO ? null : modulo }),
          "Asignatura movida",
        )
      }}
    >
      <DialogHeader>
        <DialogTitle>Mover la asignatura</DialogTitle>
        <DialogDescription>«{asignatura.nombre}». Elige el módulo al que pasa o déjala como directa del curso.</DialogDescription>
      </DialogHeader>
      <SelectorModulo curso={curso} id="mover" valor={modulo} setValor={setModulo} />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={sinCambio} etiqueta="Mover" onVolver={onCerrar} />
    </form>
  )
}

function DialogoQuitar({ titulo, descripcion, accion, exito, onCerrar }: { titulo: string; descripcion: string; accion: () => Promise<ResultadoAccion>; exito: string; onCerrar: (elementoQuitado?: boolean) => void }) {
  // Al quitar, el botón que abrió el diálogo desaparece: el foco pasa al encabezado de la estructura.
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        enviar(accion, exito)
      }}
    >
      <DialogHeader>
        <DialogTitle>{titulo}</DialogTitle>
        <DialogDescription>{descripcion}</DialogDescription>
      </DialogHeader>
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} etiqueta="Quitar" destructivo onVolver={() => onCerrar(false)} />
    </form>
  )
}
