"use client"

import { ETIQUETA_ZONA } from "@/lib/config/region"
import { useState } from "react"
import { Info } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ErrorForm, Pie, useEnvio } from "@/components/cursos/curso-detalle"
import { CampoMotivo } from "@/components/cursos/tutores-curso"
import type { Dialogo } from "@/components/grupos/comunes"
import {
  agregarGrupoAction,
  archivarConjuntoAction,
  archivarGrupoAction,
  asignarIntegranteAction,
  borrarConjuntoAction,
  borrarGrupoAction,
  cambiarInscripcionAction,
  crearConjuntoAction,
  editarConjuntoAction,
  editarGrupoAction,
  moverIntegranteAction,
  quitarIntegranteAction,
  repartirAction,
  type ResultadoReparto,
} from "@/lib/grupos/actions"
import { hoyEcuador } from "@/lib/admisiones/tipos"
import { MAX_CAPACIDAD, MAX_GRUPOS, fechaDiaLegible, fechaInicialAbrir, fechaInicialEdicion, minimoFecha, motivoValido, nombrePersona, textoPlazas, type ConjuntoApi, type ModoConjuntoApi } from "@/lib/grupos/tipos"

type Cerrar = (huboCambio?: boolean) => void
const num = (v: string) => (v.trim() === "" ? null : Number(v))

function CampoNumero({ id, etiqueta, valor, setValor, max, obligatorio, ayuda }: { id: string; etiqueta: string; valor: string; setValor: (v: string) => void; max: number; obligatorio?: boolean; ayuda?: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{obligatorio ? etiqueta : `${etiqueta} (opcional)`}</FieldLabel>
      <Input id={id} type="number" inputMode="numeric" min={1} max={max} step={1} value={valor} required={obligatorio} aria-describedby={ayuda ? `${id}-ayuda` : undefined} onChange={(e) => setValor(e.target.value)} />
      {ayuda && <FieldDescription id={`${id}-ayuda`}>{ayuda}</FieldDescription>}
    </Field>
  )
}

/** La fecha se escribe en el selector del navegador y viaja como AAAA-MM-DD; en pantalla se explica en DD/MM/AAAA. */
function CampoFecha({ id, valor, setValor, venció, original }: { id: string; valor: string; setValor: (v: string) => void; venció?: boolean; original?: string }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>Fecha límite de inscripción (opcional)</FieldLabel>
      <Input id={id} type="date" min={minimoFecha(valor, original, hoyEcuador())} value={valor} aria-describedby={`${id}-ayuda`} onChange={(e) => setValor(e.target.value)} />
      <FieldDescription id={`${id}-ayuda`}>
        {valor ? `Fecha elegida: ${fechaDiaLegible(valor)}. ` : "Sin fecha límite. "}
        La inscripción vence al terminar ese día ({ETIQUETA_ZONA}). Vacía: sin fecha límite.
        {venció && " La fecha límite ya venció; si no la cambias, se conserva vencida."}
      </FieldDescription>
    </Field>
  )
}

function CampoSelect({ id, etiqueta, items, valor, setValor, placeholder }: { id: string; etiqueta: string; items: { value: string; label: string; disabled?: boolean }[]; valor: string; setValor: (v: string) => void; placeholder: string }) {
  return (
    <Field>
      <FieldLabel id={`${id}-etiqueta`}>{etiqueta}</FieldLabel>
      <Select items={items} value={valor || null} onValueChange={(v) => setValor((v as string | null) ?? "")}>
        <SelectTrigger className="w-full" aria-labelledby={`${id}-etiqueta`}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((o) => (
              <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  )
}

const gruposComoOpciones = (c: ConjuntoApi, excluir?: string) =>
  c.grupos
    .filter((g) => g.id !== excluir && !g.archivado)
    .map((g) => ({ value: g.id, label: g.plazasLibres === 0 ? `${g.nombre} · lleno` : `${g.nombre} · ${textoPlazas(g.plazasLibres)}`, disabled: g.plazasLibres === 0 }))

// ------------------------------------------------------------------ crear y editar conjunto
export function DialogoCrearConjunto({ asignaturaId, onCerrar }: { asignaturaId: string; onCerrar: Cerrar }) {
  const [nombre, setNombre] = useState("")
  const [descripcion, setDescripcion] = useState("")
  const [modo, setModo] = useState<ModoConjuntoApi>("manual")
  const [cantidad, setCantidad] = useState("2")
  const [maxima, setMaxima] = useState("5")
  const [minima, setMinima] = useState("")
  const [fecha, setFecha] = useState("")
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  const modos = [
    { value: "manual", label: "Manual: yo asigno a los estudiantes" },
    { value: "inscripcion", label: "Por inscripción: los estudiantes se unen" },
  ]
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        enviar(
          () =>
            crearConjuntoAction(asignaturaId, {
              nombre,
              descripcion,
              modo,
              cantidadGrupos: num(cantidad) ?? undefined,
              capacidadMaxima: num(maxima) ?? undefined,
              capacidadMinima: num(minima) ?? undefined,
              fechaLimiteInscripcion: modo === "inscripcion" ? fecha || null : null,
            }),
          "Conjunto creado",
        )
      }}
    >
      <DialogHeader>
        <DialogTitle>Nuevo conjunto de grupos</DialogTitle>
        <DialogDescription>Un conjunto agrupa los grupos de la asignatura para un fin (por ejemplo, «Grupos del ensayo final»). El modo no se puede cambiar después.</DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="conjunto-nombre">Nombre</FieldLabel>
        <Input id="conjunto-nombre" value={nombre} maxLength={200} required onChange={(e) => setNombre(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="conjunto-descripcion">Descripción (opcional)</FieldLabel>
        <Textarea id="conjunto-descripcion" value={descripcion} maxLength={2000} onChange={(e) => setDescripcion(e.target.value)} />
      </Field>
      <CampoSelect id="conjunto-modo" etiqueta="Cómo se forman los grupos" items={modos} valor={modo} setValor={(v) => setModo(v === "inscripcion" ? "inscripcion" : "manual")} placeholder="Elige el modo" />
      <div className="grid gap-4 sm:grid-cols-3">
        <CampoNumero id="conjunto-cantidad" etiqueta="Cantidad de grupos" valor={cantidad} setValor={setCantidad} max={MAX_GRUPOS} obligatorio />
        <CampoNumero id="conjunto-maxima" etiqueta="Capacidad máxima" valor={maxima} setValor={setMaxima} max={MAX_CAPACIDAD} obligatorio />
        <CampoNumero id="conjunto-minima" etiqueta="Capacidad mínima" valor={minima} setValor={setMinima} max={MAX_CAPACIDAD} />
      </div>
      <p className="text-xs text-muted-foreground">Se crean los grupos «Grupo 1», «Grupo 2»… con esa capacidad; luego puedes renombrarlos y ajustar cada uno. La mínima solo marca el grupo «por debajo del mínimo».</p>
      {modo === "inscripcion" && <CampoFecha id="conjunto-fecha" valor={fecha} setValor={setFecha} />}
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={!nombre.trim()} etiqueta="Crear conjunto" onVolver={() => onCerrar(false)} />
    </form>
  )
}

/** Edita REEMPLAZANDO (D-125): se envían siempre nombre, descripción y fecha límite con lo que ves en el formulario. */
export function DialogoEditarConjunto({ conjunto, onCerrar }: { conjunto: ConjuntoApi; onCerrar: Cerrar }) {
  const [nombre, setNombre] = useState(conjunto.nombre)
  const [descripcion, setDescripcion] = useState(conjunto.descripcion ?? "")
  const [fecha, setFecha] = useState(fechaInicialEdicion(conjunto))
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        enviar(() => editarConjuntoAction(conjunto.id, { nombre, descripcion: descripcion || null, fechaLimiteInscripcion: conjunto.modo === "inscripcion" ? fecha || null : null }), "Conjunto actualizado")
      }}
    >
      <DialogHeader>
        <DialogTitle>Editar el conjunto</DialogTitle>
        <DialogDescription>Lo que dejes vacío se quita. El modo ({conjunto.modo === "manual" ? "manual" : "por inscripción"}) no cambia.</DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="editar-conjunto-nombre">Nombre</FieldLabel>
        <Input id="editar-conjunto-nombre" value={nombre} maxLength={200} required onChange={(e) => setNombre(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="editar-conjunto-descripcion">Descripción (opcional)</FieldLabel>
        <Textarea id="editar-conjunto-descripcion" value={descripcion} maxLength={2000} onChange={(e) => setDescripcion(e.target.value)} />
      </Field>
      {conjunto.modo === "inscripcion" && <CampoFecha id="editar-conjunto-fecha" valor={fecha} setValor={setFecha} venció={conjunto.inscripcionVencida} original={fechaInicialEdicion(conjunto)} />}
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={!nombre.trim()} etiqueta="Guardar" onVolver={() => onCerrar(false)} />
    </form>
  )
}

export function DialogoAbrirInscripcion({ conjunto, onCerrar }: { conjunto: ConjuntoApi; onCerrar: Cerrar }) {
  const [fecha, setFecha] = useState(fechaInicialAbrir(conjunto))
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        enviar(() => cambiarInscripcionAction(conjunto.id, "abrir", fecha || null), "Inscripción abierta")
      }}
    >
      <DialogHeader>
        <DialogTitle>Abrir la inscripción</DialogTitle>
        <DialogDescription>Los estudiantes de «{conjunto.nombre}» podrán unirse a un grupo con plazas. Después no podrán cambiarse ni salir por su cuenta.</DialogDescription>
      </DialogHeader>
      <CampoFecha id="abrir-fecha" valor={fecha} setValor={setFecha} venció={conjunto.inscripcionVencida} />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} etiqueta="Abrir inscripción" onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ grupos
export function DialogoGrupo({ conjunto, grupo, onCerrar }: { conjunto: ConjuntoApi; grupo?: { id: string; nombre: string; capacidadMaxima: number; capacidadMinima: number | null; totalIntegrantes: number }; onCerrar: Cerrar }) {
  const [nombre, setNombre] = useState(grupo?.nombre ?? "")
  const [maxima, setMaxima] = useState(String(grupo?.capacidadMaxima ?? 5))
  const [minima, setMinima] = useState(grupo?.capacidadMinima != null ? String(grupo.capacidadMinima) : "")
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        const datos = { capacidadMaxima: num(maxima) ?? 0, capacidadMinima: num(minima) }
        enviar(() => (grupo ? editarGrupoAction(grupo.id, { nombre, ...datos }) : agregarGrupoAction(conjunto.id, { nombre: nombre || undefined, ...datos })), grupo ? "Grupo actualizado" : "Grupo agregado")
      }}
    >
      <DialogHeader>
        <DialogTitle>{grupo ? "Editar el grupo" : "Agregar un grupo"}</DialogTitle>
        <DialogDescription>
          {grupo
            ? `Conjunto «${conjunto.nombre}». Lo que dejes vacío se quita (la capacidad mínima es opcional). Tiene ${grupo.totalIntegrantes} ${grupo.totalIntegrantes === 1 ? "integrante" : "integrantes"}: la capacidad máxima no puede ser menor.`
            : `Conjunto «${conjunto.nombre}». Si no escribes el nombre, se llama «Grupo N».`}
        </DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="grupo-nombre">{grupo ? "Nombre" : "Nombre (opcional)"}</FieldLabel>
        <Input id="grupo-nombre" value={nombre} maxLength={100} required={Boolean(grupo)} onChange={(e) => setNombre(e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <CampoNumero id="grupo-maxima" etiqueta="Capacidad máxima" valor={maxima} setValor={setMaxima} max={MAX_CAPACIDAD} obligatorio />
        <CampoNumero id="grupo-minima" etiqueta="Capacidad mínima" valor={minima} setValor={setMinima} max={MAX_CAPACIDAD} ayuda="Solo marca el grupo como «por debajo del mínimo»." />
      </div>
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={Boolean(grupo) && !nombre.trim()} etiqueta={grupo ? "Guardar" : "Agregar grupo"} onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ integrantes
export function DialogoAsignar({ conjunto, persona, onCerrar }: { conjunto: ConjuntoApi; persona: { matriculaId: string; nombres: string; apellidos: string }; onCerrar: Cerrar }) {
  const [grupoId, setGrupoId] = useState("")
  const [motivo, setMotivo] = useState("")
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  const nombre = nombrePersona(persona)
  const invalido = !grupoId || (motivo.trim() !== "" && !motivoValido(motivo))
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) enviar(() => asignarIntegranteAction(grupoId, persona.matriculaId, motivo), `Se asignó a ${nombre}`)
      }}
    >
      <DialogHeader>
        <DialogTitle>Asignar a un grupo</DialogTitle>
        <DialogDescription>
          {nombre} no tiene grupo en «{conjunto.nombre}». Los grupos llenos no admiten a nadie más.
        </DialogDescription>
      </DialogHeader>
      <CampoSelect id="asignar-grupo" etiqueta={`Asignar a ${nombre} a…`} items={gruposComoOpciones(conjunto)} valor={grupoId} setValor={setGrupoId} placeholder="Elige un grupo" />
      <CampoMotivo id="asignar-grupo" valor={motivo} setValor={setMotivo} obligatorio={false} />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta="Asignar" onVolver={() => onCerrar(false)} />
    </form>
  )
}

export function DialogoMover({ conjunto, integrante, grupoActual, onCerrar }: { conjunto: ConjuntoApi; integrante: { pertenenciaId: string; nombres: string; apellidos: string }; grupoActual: { id: string; nombre: string }; onCerrar: Cerrar }) {
  const [destino, setDestino] = useState("")
  const [motivo, setMotivo] = useState("")
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  const nombre = nombrePersona(integrante)
  const invalido = !destino || !motivoValido(motivo)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) enviar(() => moverIntegranteAction(integrante.pertenenciaId, destino, motivo), `Se movió a ${nombre}`)
      }}
    >
      <DialogHeader>
        <DialogTitle>Mover de grupo</DialogTitle>
        <DialogDescription>
          {nombre} está en «{grupoActual.nombre}». El cambio queda en el historial con tu motivo.
        </DialogDescription>
      </DialogHeader>
      <CampoSelect id="mover-destino" etiqueta={`Mover a ${nombre} a…`} items={gruposComoOpciones(conjunto, grupoActual.id)} valor={destino} setValor={setDestino} placeholder="Elige el grupo de destino" />
      <CampoMotivo id="mover" valor={motivo} setValor={setMotivo} obligatorio />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta="Mover" onVolver={() => onCerrar(false)} />
    </form>
  )
}

export function DialogoQuitar({ integrante, grupoActual, onCerrar }: { integrante: { pertenenciaId: string; nombres: string; apellidos: string }; grupoActual: { nombre: string }; onCerrar: Cerrar }) {
  const [motivo, setMotivo] = useState("")
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  const nombre = nombrePersona(integrante)
  const invalido = !motivoValido(motivo)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalido) enviar(() => quitarIntegranteAction(integrante.pertenenciaId, motivo), `Se quitó a ${nombre} del grupo`)
      }}
    >
      <DialogHeader>
        <DialogTitle>Quitar del grupo</DialogTitle>
        <DialogDescription>
          {nombre} saldrá de «{grupoActual.nombre}» y quedará sin grupo. El cambio queda en el historial con tu motivo.
        </DialogDescription>
      </DialogHeader>
      <CampoMotivo id="quitar" valor={motivo} setValor={setMotivo} obligatorio />
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta="Quitar" destructivo onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ confirmaciones
type Confirmar = Extract<
  Dialogo,
  { tipo: "cerrarInscripcion" | "repartir" | "borrarConjunto" | "borrarGrupo" | "archivarConjunto" | "restaurarConjunto" | "archivarGrupo" | "restaurarGrupo" }
>

/** Confirmación de acciones con consecuencias. El reparto devuelve su resumen para anunciarlo en la página. */
export function DialogoConfirmar({ dialogo, onCerrar, onReparto }: { dialogo: Confirmar; onCerrar: Cerrar; onReparto: (r: Extract<ResultadoReparto, { ok: true }>["reparto"], conjunto: string) => void }) {
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  const c = dialogo.conjunto
  let titulo: string
  let texto: string
  let boton: string
  let exito: string
  let accion: () => Promise<{ ok: true } | { ok: false; mensaje: string }>
  switch (dialogo.tipo) {
    case "cerrarInscripcion":
      titulo = "Cerrar la inscripción"
      texto = `Los estudiantes ya no podrán unirse a los grupos de «${c.nombre}». Quienes ya están en un grupo se quedan.`
      boton = "Cerrar inscripción"
      exito = "Inscripción cerrada"
      accion = () => cambiarInscripcionAction(c.id, "cerrar")
      break
    case "repartir":
      titulo = "Repartir a los que faltan"
      texto = `Se asignará al azar a los ${c.sinGrupo.length} ${c.sinGrupo.length === 1 ? "estudiante sin grupo" : "estudiantes sin grupo"} de «${c.nombre}», de forma equilibrada y respetando la capacidad máxima. Si no caben todos, los que sobren quedarán sin grupo. Después puedes mover o quitar a cada uno.`
      boton = "Repartir"
      exito = "Reparto hecho"
      accion = async () => {
        const r = await repartirAction(c.id)
        if (!r.ok) return r
        onReparto(r.reparto, c.nombre)
        return { ok: true }
      }
      break
    case "borrarConjunto":
      titulo = "Borrar el conjunto"
      texto = `Se borrará «${c.nombre}» con todos sus grupos. Solo se puede si nunca tuvo integrantes: con historial no se borra.`
      boton = "Borrar conjunto"
      exito = "Conjunto borrado"
      accion = () => borrarConjuntoAction(c.id)
      break
    case "borrarGrupo":
      titulo = "Borrar el grupo"
      texto = `Se borrará «${dialogo.grupo.nombre}». Solo se puede si nunca tuvo integrantes, y el conjunto conserva al menos un grupo.`
      boton = "Borrar grupo"
      exito = "Grupo borrado"
      accion = () => borrarGrupoAction(dialogo.grupo.id)
      break
    case "archivarConjunto":
      titulo = "Archivar el conjunto"
      texto = `«${c.nombre}» dejará de mostrarse a los estudiantes y de admitir integrantes (no se podrá asignar, mover, repartir ni unirse). Conserva su historial y se puede restaurar. Solo se puede si ningún grupo tiene integrantes vigentes.`
      boton = "Archivar conjunto"
      exito = "Conjunto archivado"
      accion = () => archivarConjuntoAction(c.id, "archivar")
      break
    case "restaurarConjunto":
      titulo = "Restaurar el conjunto"
      texto = `«${c.nombre}» volverá a mostrarse y a admitir integrantes. Sus grupos archivados por separado siguen archivados.`
      boton = "Restaurar conjunto"
      exito = "Conjunto restaurado"
      accion = () => archivarConjuntoAction(c.id, "restaurar")
      break
    case "archivarGrupo":
      titulo = "Archivar el grupo"
      texto = `«${dialogo.grupo.nombre}» dejará de admitir integrantes y de mostrarse a los estudiantes; conserva su historial y se puede restaurar. Solo se puede si no tiene integrantes vigentes, y el conjunto conserva al menos un grupo sin archivar. Su nombre no se podrá reutilizar.`
      boton = "Archivar grupo"
      exito = "Grupo archivado"
      accion = () => archivarGrupoAction(dialogo.grupo.id, "archivar")
      break
    case "restaurarGrupo":
      titulo = "Restaurar el grupo"
      texto = `«${dialogo.grupo.nombre}» volverá a mostrarse y a admitir integrantes.`
      boton = "Restaurar grupo"
      exito = "Grupo restaurado"
      accion = () => archivarGrupoAction(dialogo.grupo.id, "restaurar")
      break
  }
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
        <DialogDescription>{texto}</DialogDescription>
      </DialogHeader>
      {dialogo.tipo === "repartir" && c.inscripcionAbierta && (
        <Alert>
          <Info />
          <AlertDescription>La inscripción sigue abierta: los estudiantes pueden unirse mientras tanto.</AlertDescription>
        </Alert>
      )}
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} etiqueta={boton} destructivo={dialogo.tipo.startsWith("borrar")} onVolver={() => onCerrar(false)} />
    </form>
  )
}
