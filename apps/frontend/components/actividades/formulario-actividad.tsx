"use client"

import { ETIQUETA_ZONA } from "@/lib/config/region"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { CampoSelect } from "@/components/actividades/comunes"
import { ErrorForm, Pie } from "@/components/cursos/curso-detalle"
import { CampoMotivo } from "@/components/cursos/tutores-curso"
import { crearActividadAction, editarActividadAction } from "@/lib/actividades/actions"
import {
  MAX_DESCRIPCION,
  MAX_INSTRUCCIONES,
  MAX_INTENTOS,
  MAX_TITULO,
  ahoraLocalEcuador,
  fechaLocalLegible,
  validarDatosActividad,
  type ActividadTutorApi,
  type DatosActividad,
  type ModalidadApi,
} from "@/lib/actividades/tipos"

const ERROR_RED = "No se pudo conectar con el servidor. Inténtalo de nuevo."

/** El valor de un campo de fecha-hora local viaja tal cual («AAAA-MM-DDTHH:mm», hora de Ecuador); en pantalla se explica en DD/MM/AAAA. */
export function CampoFechaHora({ id, etiqueta, valor, setValor, min, disabled, ayuda, invalido, errorId }: { id: string; etiqueta: string; valor: string; setValor: (v: string) => void; min?: string; disabled?: boolean; ayuda?: string; invalido?: boolean; errorId?: string }) {
  const legible = fechaLocalLegible(valor)
  return (
    <Field>
      <FieldLabel htmlFor={id}>{etiqueta}</FieldLabel>
      <Input id={id} type="datetime-local" value={valor} min={min} required disabled={disabled} aria-invalid={invalido || undefined} aria-describedby={invalido && errorId ? `${id}-ayuda ${errorId}` : `${id}-ayuda`} onChange={(e) => setValor(e.target.value)} />
      <FieldDescription id={`${id}-ayuda`}>
        {legible ? `Fecha elegida: ${legible} (${ETIQUETA_ZONA}).` : `Elige la fecha y la hora (${ETIQUETA_ZONA}).`}
        {ayuda ? ` ${ayuda}` : ""}
      </FieldDescription>
    </Field>
  )
}

/**
 * Crear o editar una actividad. Al editar se envía TODO (PUT reemplaza). Los campos que `permisos` no deja cambiar se muestran
 * bloqueados con su valor; tras publicar se pide el motivo (D-153, D-156).
 */
export function DialogoActividad({
  asignaturaId,
  actividad,
  conjuntos,
  onCerrar,
}: {
  asignaturaId: string
  actividad?: ActividadTutorApi
  /** Conjuntos que se pueden elegir (sin archivados, D-155). */
  conjuntos: { id: string; nombre: string }[]
  onCerrar: (huboCambio?: boolean) => void
}) {
  const router = useRouter()
  const permisos = actividad?.permisos
  const [titulo, setTitulo] = useState(actividad?.titulo ?? "")
  const [descripcion, setDescripcion] = useState(actividad?.descripcion ?? "")
  const [instrucciones, setInstrucciones] = useState(actividad?.instrucciones ?? "")
  const [publicacion, setPublicacion] = useState(actividad?.fechaPublicacion.local ?? "")
  const [vencimiento, setVencimiento] = useState(actividad?.fechaVencimiento.local ?? "")
  const [intentos, setIntentos] = useState(String(actividad?.intentosMaximos ?? 1))
  const [modalidad, setModalidad] = useState<ModalidadApi>(actividad?.modalidad ?? "individual")
  const [conjuntoId, setConjuntoId] = useState(actividad?.conjunto?.id ?? "")
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()

  const fechasLibres = permisos ? permisos.fechas : true
  const modalidadLibre = permisos ? permisos.modalidadYConjunto : true
  const exigirMotivo = Boolean(permisos?.motivoObligatorio)
  // Si el conjunto de la actividad se archivó después, se conserva visible con su aviso (D-155).
  const opcionesConjunto = [...conjuntos.map((c) => ({ value: c.id, label: c.nombre }))]
  if (actividad?.conjunto && !opcionesConjunto.some((o) => o.value === actividad.conjunto!.id)) opcionesConjunto.unshift({ value: actividad.conjunto.id, label: `${actividad.conjunto.nombre}${actividad.conjunto.archivado ? " (archivado)" : ""}` })
  const intentosMin = permisos && !permisos.bajarIntentos ? actividad!.intentosMaximos : 1

  const datos: DatosActividad = {
    titulo,
    descripcion: descripcion || null,
    instrucciones: instrucciones || null,
    fechaPublicacion: publicacion,
    fechaVencimiento: vencimiento,
    intentosMaximos: Number(intentos),
    modalidad,
    conjuntoId: modalidad === "grupal" ? conjuntoId || null : null,
    ...(motivo.trim() ? { motivo } : {}),
  }
  const problema = validarDatosActividad(datos, exigirMotivo)
  const sinConjuntos = modalidad === "grupal" && opcionesConjunto.length === 0

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (problema) return setError(problema)
    empezar(async () => {
      try {
        const r = actividad ? await editarActividadAction(actividad.id, datos, exigirMotivo) : await crearActividadAction(asignaturaId, datos)
        if (!r.ok) {
          setError(r.mensaje)
          toast.error("No se completó la operación", { description: r.mensaje })
          return
        }
        toast.success(actividad ? "Actividad actualizada" : "Borrador creado")
        onCerrar(true)
        const nuevaId = !actividad && "actividadId" in r && typeof r.actividadId === "string" ? r.actividadId : null
        if (nuevaId) router.push(`/tutor/actividades/${encodeURIComponent(asignaturaId)}/${encodeURIComponent(nuevaId)}`)
        else router.refresh()
      } catch {
        setError(ERROR_RED)
      }
    })
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={enviar} noValidate>
      <DialogHeader>
        <DialogTitle>{actividad ? "Editar la actividad" : "Nueva actividad"}</DialogTitle>
        <DialogDescription>
          {actividad
            ? "Se guardan todos los campos tal como los ves: lo que dejes vacío se quita. Los campos bloqueados ya no se pueden cambiar con la actividad visible o con entregas."
            : "Se crea como borrador: los estudiantes no la ven hasta que la publiques y llegue su fecha de publicación."}
        </DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="actividad-titulo">Título</FieldLabel>
        <Input id="actividad-titulo" value={titulo} maxLength={MAX_TITULO} required onChange={(e) => setTitulo(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="actividad-descripcion">Descripción (opcional)</FieldLabel>
        <Textarea id="actividad-descripcion" value={descripcion} maxLength={MAX_DESCRIPCION} onChange={(e) => setDescripcion(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="actividad-instrucciones">Instrucciones (opcional)</FieldLabel>
        <Textarea id="actividad-instrucciones" className="min-h-28" value={instrucciones} maxLength={MAX_INSTRUCCIONES} onChange={(e) => setInstrucciones(e.target.value)} />
        <FieldDescription>Texto plano: los saltos de línea se conservan.</FieldDescription>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <CampoFechaHora id="actividad-publicacion" etiqueta="Se publica el" valor={publicacion} setValor={setPublicacion} disabled={!fechasLibres} ayuda={fechasLibres ? "Los estudiantes la ven desde este momento." : "Ya no se puede cambiar."} />
        <CampoFechaHora id="actividad-vencimiento" etiqueta="Vence el" valor={vencimiento} setValor={setVencimiento} min={fechasLibres ? publicacion || ahoraLocalEcuador() : undefined} disabled={!fechasLibres} ayuda={fechasLibres ? "Después no se aceptan más entregas." : "Ya no se puede cambiar."} />
      </div>
      <Field>
        <FieldLabel htmlFor="actividad-intentos">Intentos permitidos</FieldLabel>
        <Input id="actividad-intentos" type="number" inputMode="numeric" min={intentosMin} max={MAX_INTENTOS} step={1} value={intentos} required aria-describedby="actividad-intentos-ayuda" onChange={(e) => setIntentos(e.target.value)} />
        <FieldDescription id="actividad-intentos-ayuda">De 1 a {MAX_INTENTOS}. {permisos && !permisos.bajarIntentos ? "Con entregas ya no se pueden bajar." : "Cada envío usa un intento."}</FieldDescription>
      </Field>
      <CampoSelect
        id="actividad-modalidad"
        etiqueta="Modalidad"
        items={[
          { value: "individual", label: "Individual: cada estudiante entrega" },
          { value: "grupal", label: "Grupal: entrega un grupo" },
        ]}
        valor={modalidad}
        setValor={(v) => setModalidad(v === "grupal" ? "grupal" : "individual")}
        placeholder="Elige la modalidad"
        disabled={!modalidadLibre}
      />
      {modalidad === "grupal" && (
        <>
          <CampoSelect id="actividad-conjunto" etiqueta="Conjunto de grupos" items={opcionesConjunto} valor={conjuntoId} setValor={setConjuntoId} placeholder="Elige el conjunto" disabled={!modalidadLibre} />
          {sinConjuntos && <p className="text-xs text-muted-foreground">La asignatura no tiene conjuntos de grupos activos. Créalo primero en Grupos.</p>}
          <p className="text-xs text-muted-foreground">Cualquier integrante entrega por el grupo; los intentos se cuentan por grupo y quien no tenga grupo no puede entregar.</p>
        </>
      )}
      {!modalidadLibre && <p className="text-xs text-muted-foreground">La modalidad y el conjunto ya no se pueden cambiar porque la actividad tiene entregas.</p>}
      {exigirMotivo && <CampoMotivo id="actividad" valor={motivo} setValor={setMotivo} obligatorio />}
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={sinConjuntos} etiqueta={actividad ? "Guardar cambios" : "Crear borrador"} onVolver={() => onCerrar(false)} />
    </form>
  )
}
