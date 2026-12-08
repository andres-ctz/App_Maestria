import { useId } from "react"
import { ToneBadge } from "@/components/status/status-badge"
import { ETIQUETA_NIVEL_RIESGO, mensajeRiesgoEstudiante, textoProgreso, textoPuntos, textoRiesgo, tonoRiesgo, type AsignaturaRiesgoApi, type NivelFiltroRiesgo, type RiesgoApi } from "@/lib/seguimiento/tipos"

/** Nivel de riesgo siempre con texto («Riesgo: Alto»): el color solo lo refuerza. */
export function NivelRiesgo({ riesgo, prefijo = false }: { riesgo: RiesgoApi | null; prefijo?: boolean }) {
  const texto = textoRiesgo(riesgo)
  return <ToneBadge tone={tonoRiesgo(riesgo?.nivel ?? null)}>{prefijo ? `Riesgo: ${texto}` : texto}</ToneBadge>
}

function NivelAsignatura({ nivel, pocosDatos }: { nivel: NivelFiltroRiesgo; pocosDatos: boolean }) {
  return <ToneBadge tone={tonoRiesgo(nivel)}>{textoRiesgo({ nivel: nivel === "sin-calcular" ? null : nivel, pocosDatos })}</ToneBadge>
}

/** Riesgo por asignatura (D-389): nivel, explicación y, si el rol los recibe, los puntos. La coordinación no recibe puntos (D-415). */
export function RiesgoPorAsignatura({ asignaturas, vacio = "Sin asignaturas para mostrar." }: { asignaturas: AsignaturaRiesgoApi[]; vacio?: string }) {
  if (asignaturas.length === 0) return <p className="text-sm text-muted-foreground">{vacio}</p>
  return (
    <ul className="flex flex-col gap-2">
      {asignaturas.map((a) => (
        <li key={a.asignaturaId} className="flex min-w-0 flex-col gap-1.5 rounded-lg border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 text-sm font-medium break-words">{a.nombre}</span>
            <NivelAsignatura nivel={a.nivel} pocosDatos={a.pocosDatos} />
          </div>
          {a.explicacion && <p className="text-sm text-muted-foreground">{a.explicacion}</p>}
          {a.puntos && (
            <dl className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-2 text-xs">
              <Punto etiqueta="Obtenidos" valor={textoPuntos(a.puntos.obtenidos)} />
              <Punto etiqueta="Evaluados" valor={`${textoPuntos(a.puntos.evaluados)} de ${textoPuntos(a.puntos.total)}`} />
              <Punto etiqueta="Máximo alcanzable" valor={textoPuntos(a.puntos.maximoAlcanzable)} />
              <Punto etiqueta="Mínimo para aprobar" valor={String(a.puntos.notaMinima)} />
            </dl>
          )}
        </li>
      ))}
    </ul>
  )
}

function Punto({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground">{etiqueta}</dt>
      <dd className="font-medium tabular-nums">{valor}</dd>
    </div>
  )
}

/** Sección de riesgo para la ficha de gestión y el detalle del tutor: nivel, explicación, vigencia y detalle por asignatura. */
export function SeccionRiesgo({ riesgo, titulo = "Riesgo académico", nivel = 3 }: { riesgo: RiesgoApi | null; titulo?: string; nivel?: 2 | 3 }) {
  const H = nivel === 2 ? "h2" : "h3"
  const idTitulo = useId()
  return (
    <section className="flex flex-col gap-3" aria-labelledby={idTitulo}>
      <div className="flex flex-wrap items-center gap-2">
        <H id={idTitulo} className="text-sm font-medium">{titulo}</H>
        <NivelRiesgo riesgo={riesgo} />
      </div>
      {!riesgo ? (
        <p className="text-sm text-muted-foreground">El riesgo no está disponible por ahora.</p>
      ) : (
        <>
          {riesgo.explicacion && <p className="text-sm text-muted-foreground">{riesgo.explicacion}</p>}
          {riesgo.progreso && textoProgreso(riesgo.progreso) && (
            <p className="text-sm">
              Progreso evaluado: <span className="font-medium tabular-nums">{textoProgreso(riesgo.progreso)}</span> ({textoPuntos(riesgo.progreso.puntosEvaluados)} de {textoPuntos(riesgo.progreso.puntosTotales)} puntos)
            </p>
          )}
          <RiesgoPorAsignatura asignaturas={riesgo.asignaturas} />
          {riesgo.vigenteDesde && <p className="text-xs text-muted-foreground">Vigente desde el {riesgo.vigenteDesde.texto}.</p>}
        </>
      )}
    </section>
  )
}

/** Tarjeta del estudiante (D-392): su progreso en %, su nivel de riesgo con un texto empático y su detalle por asignatura. */
export function RiesgoEstudiante({ riesgo, id }: { riesgo: RiesgoApi | null; id: string }) {
  if (!riesgo) return null
  const progreso = textoProgreso(riesgo.progreso)
  const ancho = Math.min(100, Math.max(0, riesgo.progreso?.porcentaje ?? 0))
  return (
    <section className="flex flex-col gap-3" aria-labelledby={`riesgo-${id}`}>
      <h3 id={`riesgo-${id}`} className="text-sm font-medium">
        Tu progreso y tu riesgo académico
      </h3>
      {progreso && riesgo.progreso && (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm">
            Has completado <span className="font-medium tabular-nums">{progreso}</span> de los puntos de tus asignaturas ({textoPuntos(riesgo.progreso.puntosEvaluados)} de {textoPuntos(riesgo.progreso.puntosTotales)}).
          </p>
          <div role="progressbar" aria-label="Progreso evaluado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ancho} aria-valuetext={progreso} className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary" style={{ width: `${ancho}%` }} />
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">Nivel de riesgo:</span>
        <NivelRiesgo riesgo={riesgo} />
      </div>
      <p className="text-sm text-muted-foreground">{mensajeRiesgoEstudiante(riesgo)}</p>
      <RiesgoPorAsignatura asignaturas={riesgo.asignaturas} vacio="Todavía no hay asignaturas evaluables." />
      {riesgo.vigenteDesde && <p className="text-xs text-muted-foreground">Vigente desde el {riesgo.vigenteDesde.texto}. Solo cuentan calificaciones ya publicadas.</p>}
    </section>
  )
}

/** Opciones del filtro por nivel: «Todos los niveles» más los cuatro niveles. */
export const OPCIONES_FILTRO_RIESGO = [{ value: "todos", label: "Todos los niveles de riesgo" }, ...(Object.entries(ETIQUETA_NIVEL_RIESGO) as [NivelFiltroRiesgo, string][]).map(([value, label]) => ({ value, label: `Riesgo: ${label}` }))]
