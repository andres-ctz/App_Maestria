"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { CampoSelect } from "@/components/actividades/comunes"
import { CampoFechaHora } from "@/components/actividades/formulario-actividad"
import { Pie } from "@/components/cursos/curso-detalle"
import { CampoMotivo } from "@/components/cursos/tutores-curso"
import { Casilla, ErrorFormulario } from "@/components/evaluaciones/comunes"
import { ahoraLocalEcuador } from "@/lib/actividades/tipos"
import { crearEvaluacionAction, editarEvaluacionAction } from "@/lib/evaluaciones/actions"
import {
  MAX_DURACION_MINUTOS,
  MAX_INSTRUCCIONES,
  MAX_INTENTOS,
  MAX_TITULO,
  MOMENTOS,
  etiquetaMomento,
  revisarDatosEvaluacion,
  type DatosEvaluacion,
  type EvaluacionTutorApi,
  type MomentoRevisionApi,
  type NavegacionApi,
} from "@/lib/evaluaciones/tipos"

const ERROR_RED = "No se pudo conectar con el servidor. Inténtalo de nuevo."
const itemsMomento = MOMENTOS.map((m) => ({ value: m, label: etiquetaMomento[m] }))

/**
 * Crear o editar una evaluación. Al editar se envía TODO (PUT reemplaza). Lo que `permisos` no deja cambiar se muestra bloqueado con
 * su valor: las fechas con la evaluación visible; la duración, la navegación y el orden aleatorio con intentos hechos (D-187, D-190).
 */
export function DialogoEvaluacion({ asignaturaId, evaluacion, sustituye, onCerrar }: { asignaturaId: string; evaluacion?: EvaluacionTutorApi; /** D-253: crea la sustituta de esta evaluación invalidada, con su configuración precargada (sin fechas ni preguntas). */ sustituye?: EvaluacionTutorApi; onCerrar: (huboCambio?: boolean) => void }) {
  const router = useRouter()
  const base = evaluacion ?? sustituye
  const permisos = evaluacion?.permisos
  const [titulo, setTitulo] = useState(sustituye ? `${sustituye.titulo} (sustituta)`.slice(0, MAX_TITULO) : (evaluacion?.titulo ?? ""))
  const [instrucciones, setInstrucciones] = useState(base?.instrucciones ?? "")
  const [publicacion, setPublicacion] = useState(evaluacion?.fechaPublicacion.local ?? "")
  const [apertura, setApertura] = useState(evaluacion?.fechaApertura.local ?? "")
  const [cierre, setCierre] = useState(evaluacion?.fechaCierre.local ?? "")
  const [duracion, setDuracion] = useState(String(base?.duracionMinutos ?? 60))
  const [intentos, setIntentos] = useState(String(base?.intentosMaximos ?? 1))
  const [navegacion, setNavegacion] = useState<NavegacionApi>(base?.navegacion ?? "libre")
  const [azarPreguntas, setAzarPreguntas] = useState(base?.ordenAleatorioPreguntas ?? false)
  const [azarOpciones, setAzarOpciones] = useState(base?.ordenAleatorioOpciones ?? false)
  const [verRespuestas, setVerRespuestas] = useState<MomentoRevisionApi>(base?.verRespuestas ?? "al_publicar")
  const [verAciertos, setVerAciertos] = useState<MomentoRevisionApi>(base?.verAciertos ?? "al_publicar")
  const [verCorrectas, setVerCorrectas] = useState<MomentoRevisionApi>(base?.verCorrectas ?? "al_publicar")
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<{ campo: string; mensaje: string } | null>(null)
  const [pendiente, empezar] = useTransition()

  const fechasLibres = permisos ? permisos.fechas : true
  const estructuraLibre = permisos ? permisos.estructura : true
  const exigirMotivo = Boolean(permisos?.motivoObligatorio)
  const intentosMin = permisos && !permisos.bajarIntentos ? evaluacion!.intentosMaximos : 1
  const invalido = (campo: string) => (error?.campo === campo ? true : undefined)
  const descrito = (campo: string) => (error?.campo === campo ? "eval-error" : undefined)

  const datos: DatosEvaluacion = {
    ...(sustituye ? { sustituyeAId: sustituye.id } : {}),
    titulo,
    instrucciones: instrucciones || null,
    fechaPublicacion: publicacion,
    fechaApertura: apertura,
    fechaCierre: cierre,
    duracionMinutos: duracion.trim() === "" ? Number.NaN : Number(duracion),
    intentosMaximos: intentos.trim() === "" ? Number.NaN : Number(intentos),
    navegacion,
    ordenAleatorioPreguntas: azarPreguntas,
    ordenAleatorioOpciones: azarOpciones,
    verRespuestas,
    verAciertos,
    verCorrectas,
    ...(motivo.trim() ? { motivo } : {}),
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const problema = revisarDatosEvaluacion(datos, exigirMotivo)
    if (problema) return setError(problema)
    empezar(async () => {
      try {
        const r = evaluacion ? await editarEvaluacionAction(evaluacion.id, datos, exigirMotivo) : await crearEvaluacionAction(asignaturaId, datos)
        if (!r.ok) {
          setError({ campo: "", mensaje: r.mensaje })
          toast.error("No se completó la operación", { description: r.mensaje })
          return
        }
        toast.success(evaluacion ? "Evaluación actualizada" : "Borrador creado")
        onCerrar(true)
        const nuevaId = !evaluacion && "evaluacionId" in r && typeof r.evaluacionId === "string" ? r.evaluacionId : null
        if (nuevaId) router.push(`/tutor/evaluaciones/${encodeURIComponent(asignaturaId)}/${encodeURIComponent(nuevaId)}`)
        else router.refresh()
      } catch {
        setError({ campo: "", mensaje: ERROR_RED })
      }
    })
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={enviar} noValidate>
      <DialogHeader>
        <DialogTitle>{evaluacion ? "Editar la evaluación" : sustituye ? "Crear evaluación sustituta" : "Nueva evaluación"}</DialogTitle>
        <DialogDescription>
          {evaluacion
            ? "Se guardan todos los campos tal como los ves. Los campos bloqueados ya no se pueden cambiar con la evaluación visible o con intentos."
            : sustituye
              ? `Sustituye a «${sustituye.titulo}», que quedó invalidada. Se precarga su configuración; elige las fechas y las preguntas de nuevo. Se crea como borrador y el enlace entre ambas queda registrado.`
              : "Se crea como borrador: los estudiantes no la ven hasta que la publiques y llegue su fecha de publicación. Las preguntas se añaden después."}
        </DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="eval-titulo">Título</FieldLabel>
        <Input id="eval-titulo" value={titulo} maxLength={MAX_TITULO} required aria-invalid={invalido("titulo")} aria-describedby={descrito("titulo")} onChange={(e) => setTitulo(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="eval-instrucciones">Instrucciones (opcional)</FieldLabel>
        <Textarea id="eval-instrucciones" className="min-h-24" value={instrucciones} maxLength={MAX_INSTRUCCIONES} aria-invalid={invalido("instrucciones")} aria-describedby={descrito("instrucciones")} onChange={(e) => setInstrucciones(e.target.value)} />
        <FieldDescription>Texto plano: los saltos de línea se conservan. El estudiante las lee antes de iniciar.</FieldDescription>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <CampoFechaHora id="eval-publicacion" etiqueta="Se publica el" valor={publicacion} setValor={setPublicacion} disabled={!fechasLibres} invalido={error?.campo === "fechaPublicacion"} errorId="eval-error" ayuda={fechasLibres ? "Los estudiantes la ven desde este momento." : "Ya no se puede cambiar."} />
        <CampoFechaHora id="eval-apertura" etiqueta="Abre el" valor={apertura} setValor={setApertura} min={fechasLibres ? publicacion || ahoraLocalEcuador() : undefined} disabled={!fechasLibres} invalido={error?.campo === "fechaApertura"} errorId="eval-error" ayuda={fechasLibres ? "Desde aquí se puede iniciar un intento." : "Ya no se puede cambiar."} />
        <CampoFechaHora id="eval-cierre" etiqueta="Cierra el" valor={cierre} setValor={setCierre} min={fechasLibres ? apertura || publicacion || ahoraLocalEcuador() : undefined} disabled={!fechasLibres} invalido={error?.campo === "fechaCierre"} errorId="eval-error" ayuda={fechasLibres ? "Después no se puede iniciar ni continuar ningún intento." : "Ya no se puede cambiar."} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="eval-duracion">Duración (minutos)</FieldLabel>
          <Input
            id="eval-duracion"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_DURACION_MINUTOS}
            step={1}
            value={duracion}
            required
            disabled={!estructuraLibre}
            aria-invalid={invalido("duracionMinutos")}
            aria-describedby="eval-duracion-ayuda"
            onChange={(e) => setDuracion(e.target.value)}
          />
          <FieldDescription id="eval-duracion-ayuda">De 1 a {MAX_DURACION_MINUTOS} minutos. El tiempo no se detiene si el estudiante sale; nunca pasa del cierre.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="eval-intentos">Intentos permitidos</FieldLabel>
          <Input id="eval-intentos" type="number" inputMode="numeric" min={intentosMin} max={MAX_INTENTOS} step={1} value={intentos} required aria-invalid={invalido("intentosMaximos")} aria-describedby="eval-intentos-ayuda" onChange={(e) => setIntentos(e.target.value)} />
          <FieldDescription id="eval-intentos-ayuda">De 1 a {MAX_INTENTOS}. {permisos && !permisos.bajarIntentos ? "Con intentos ya no se pueden bajar." : "Cada inicio usa un intento."}</FieldDescription>
        </Field>
      </div>
      <CampoSelect
        id="eval-navegacion"
        etiqueta="Navegación"
        items={[
          { value: "libre", label: "Libre: el estudiante va y vuelve entre preguntas" },
          { value: "secuencial", label: "Secuencial: sin volver atrás" },
        ]}
        valor={navegacion}
        setValor={(v) => setNavegacion(v === "secuencial" ? "secuencial" : "libre")}
        placeholder="Elige la navegación"
        disabled={!estructuraLibre}
      />
      <FieldSet>
        <FieldLegend variant="label">Orden aleatorio</FieldLegend>
        <Casilla id="eval-azar-preguntas" etiqueta="Mezclar el orden de las preguntas" ayuda="Cada intento recibe su propio orden." marcada={azarPreguntas} onChange={setAzarPreguntas} disabled={!estructuraLibre} />
        <Casilla id="eval-azar-opciones" etiqueta="Mezclar el orden de las opciones" ayuda="Las preguntas de verdadero o falso conservan «Verdadero» y «Falso» en ese orden." marcada={azarOpciones} onChange={setAzarOpciones} disabled={!estructuraLibre} />
      </FieldSet>
      {!estructuraLibre && <p className="text-xs text-muted-foreground">La duración, la navegación y el orden aleatorio ya no se pueden cambiar porque la evaluación tiene intentos.</p>}
      <FieldSet>
        <FieldLegend variant="label">Revisión del estudiante</FieldLegend>
        <p className="-mt-1 text-xs text-muted-foreground">Elige cuándo ve el estudiante cada cosa, siempre con el intento ya finalizado. Las respuestas correctas con «Al enviar» solo se muestran cuando ya no le quedan intentos o la evaluación cerró.</p>
        <CampoSelect id="eval-ver-respuestas" etiqueta="Qué marcó" items={itemsMomento} valor={verRespuestas} setValor={(v) => setVerRespuestas(v as MomentoRevisionApi)} placeholder="Elige el momento" />
        <CampoSelect id="eval-ver-aciertos" etiqueta="Qué acertó" items={itemsMomento} valor={verAciertos} setValor={(v) => setVerAciertos(v as MomentoRevisionApi)} placeholder="Elige el momento" />
        <CampoSelect id="eval-ver-correctas" etiqueta="Las respuestas correctas" items={itemsMomento} valor={verCorrectas} setValor={(v) => setVerCorrectas(v as MomentoRevisionApi)} placeholder="Elige el momento" />
        <p className="text-xs text-muted-foreground">«Cuando se publiquen las calificaciones» lo muestra cuando el tutor publica las calificaciones de la evaluación.</p>
      </FieldSet>
      {exigirMotivo && <CampoMotivo id="eval" valor={motivo} setValor={setMotivo} obligatorio />}
      <ErrorFormulario id="eval-error" mensaje={error?.mensaje ?? null} />
      <Pie pendiente={pendiente} etiqueta={evaluacion ? "Guardar cambios" : "Crear borrador"} onVolver={() => onCerrar(false)} />
    </form>
  )
}
