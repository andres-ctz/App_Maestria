import { TextoLargo } from "@/components/actividades/comunes"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoIntentoBadge, TipoBadge } from "@/components/evaluaciones/comunes"
import { etiquetaOrigenFin, textoNota, textoPuntos, type IntentoDetalleTutorApi } from "@/lib/evaluaciones/tipos"

function Dato({ t, v }: { t: string; v: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{t}</dt>
      <dd className="text-sm break-words tabular-nums">{v}</dd>
    </div>
  )
}

/** Intento de un estudiante, visto por el tutor, el administrador o el coordinador: solo lectura, con las respuestas correctas. */
export function IntentoDetalleTutor({ intento: i }: { intento: IntentoDetalleTutorApi }) {
  return (
    <article aria-labelledby="titulo-intento" className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 id="titulo-intento" className="text-2xl font-semibold tracking-tight text-balance break-words">
          Intento {i.numero} de {i.estudiante}
        </h1>
        <div className="flex flex-wrap items-center gap-1.5">
          <EstadoIntentoBadge intento={i} />
          {i.pendienteRevision && <ToneBadge tone="warning">Pendiente de revisión</ToneBadge>}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Resumen</h2>
          </CardTitle>
          <CardDescription>La nota automática es provisional: la revisión y la publicación de calificaciones llegan en la siguiente fase.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 sm:grid-cols-2">
            <Dato t="Inició el" v={i.iniciadoEn.texto} />
            <Dato t={i.finalizadoEn ? "Terminó el" : "Límite del intento"} v={(i.finalizadoEn ?? i.limiteEn).texto} />
            {i.origenFin && <Dato t="Cómo terminó" v={etiquetaOrigenFin[i.origenFin]} />}
            <Dato t="Preguntas respondidas" v={`${i.respondidas} de ${i.totalPreguntas}`} />
            <Dato t="Puntos" v={i.puntosObtenidos === null ? "Sin calcular" : `${textoPuntos(i.puntosObtenidos)} de ${textoPuntos(i.puntosPosibles)}`} />
            <Dato t="Nota automática (sobre 100)" v={i.notaAutomatica === null ? "Sin calcular" : textoNota(i.notaAutomatica)} />
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">Las horas son de Ecuador (America/Guayaquil).</p>
        </CardContent>
      </Card>

      <section aria-labelledby="preguntas-intento" className="flex flex-col gap-3">
        <h2 id="preguntas-intento" className="text-lg font-semibold tracking-tight">
          Respuestas
        </h2>
        <ol className="flex flex-col gap-3">
          {i.preguntas.map((q) => (
            <li key={q.ordenMostrado}>
              <Card size="sm">
                <CardContent className="flex min-w-0 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium tabular-nums">{q.ordenMostrado}.</span>
                    <TipoBadge tipo={q.tipo} />
                    {q.obligatoria && <ToneBadge tone="info">Obligatoria</ToneBadge>}
                    {!q.respondida ? <ToneBadge tone="neutral">Sin responder</ToneBadge> : q.correcta === null ? null : <ToneBadge tone={q.correcta ? "success" : "danger"}>{q.correcta ? "Correcta" : "Incorrecta"}</ToneBadge>}
                    <ToneBadge tone="neutral">
                      {q.puntosObtenidos === null ? "" : `${textoPuntos(q.puntosObtenidos)} de `}
                      {textoPuntos(q.puntos)} pts
                    </ToneBadge>
                  </div>
                  <TextoLargo>{q.enunciado}</TextoLargo>
                  <ul aria-label={`Opciones de la pregunta ${q.ordenMostrado}`} className="flex flex-col gap-0.5 text-sm">
                    {q.opciones.map((o) => {
                      const marcada = q.elegidas.includes(o.id)
                      return (
                        <li key={o.id} className="flex flex-wrap items-baseline gap-x-2 break-words">
                          <span aria-hidden>{marcada ? "●" : "○"}</span>
                          <span>{o.texto}</span>
                          {marcada && <span className="text-xs font-medium">(marcada)</span>}
                          {o.correcta && <span className="text-xs font-medium text-success">(correcta)</span>}
                        </li>
                      )
                    })}
                  </ul>
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      </section>
    </article>
  )
}
