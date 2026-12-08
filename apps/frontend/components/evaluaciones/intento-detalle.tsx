"use client"

import { ZONA_HORARIA, ETIQUETA_ZONA } from "@/lib/config/region"
import { useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoIntentoBadge } from "@/components/evaluaciones/comunes"
import { PreguntaRevision } from "@/components/evaluaciones/revision-intento"
import { textoNotaFinal } from "@/lib/evaluaciones/calificacion"
import { etiquetaOrigenFin, textoNota, textoPuntos, type IntentoDetalleTutorApi } from "@/lib/evaluaciones/tipos"

function Dato({ t, v }: { t: string; v: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{t}</dt>
      <dd className="text-sm break-words tabular-nums">{v}</dd>
    </div>
  )
}

/**
 * Intento de un estudiante. El tutor con permiso `revisar` (del backend) puntúa pregunta por pregunta; la administración, la coordinación
 * y el curso en consulta lo ven en solo lectura, con las respuestas correctas.
 */
export function IntentoDetalleTutor({ intento: inicial }: { intento: IntentoDetalleTutorApi }) {
  // La página entrega el intento del servidor; tras puntuar, la acción devuelve el recalculado y se muestra al instante.
  const [recibido, setRecibido] = useState(inicial)
  const [i, setI] = useState(inicial)
  if (inicial !== recibido) {
    setRecibido(inicial)
    setI(inicial)
  }
  const puede = i.permisos.revisar
  const c = i.calificacion

  return (
    <article aria-labelledby="titulo-intento" className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 id="titulo-intento" className="text-2xl font-semibold tracking-tight text-balance break-words">
          Intento {i.numero} de {i.estudiante}
        </h1>
        <div className="flex flex-wrap items-center gap-1.5">
          <EstadoIntentoBadge intento={i} />
          {(i.pendientes ?? 0) > 0 && <ToneBadge tone="warning">Pendiente de revisión</ToneBadge>}
          {i.cuenta && <ToneBadge tone="info">Es el intento que cuenta</ToneBadge>}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Resumen</h2>
          </CardTitle>
          <CardDescription>
            {i.calificacionesPublicadas ? "Las calificaciones ya están publicadas: cada cambio de la revisión exige motivo." : "La nota se confirma en la evaluación, en «Estudiantes y calificaciones»."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 sm:grid-cols-2">
            <Dato t="Inició el" v={i.iniciadoEn.texto} />
            <Dato t={i.finalizadoEn ? "Terminó el" : "Límite del intento"} v={(i.finalizadoEn ?? i.limiteEn).texto} />
            {i.origenFin && <Dato t="Cómo terminó" v={etiquetaOrigenFin[i.origenFin]} />}
            <Dato t="Preguntas respondidas" v={`${i.respondidas} de ${i.totalPreguntas}`} />
            <Dato t="Puntos efectivos" v={i.puntosEfectivos === null ? "Sin calcular" : `${textoPuntos(i.puntosEfectivos)} de ${textoPuntos(i.puntosPosibles)}`} />
            <Dato t="Abiertas por revisar" v={i.pendientes === null ? "Sin calcular" : String(i.pendientes)} />
            <Dato t="Nota final del intento" v={i.estado === "en_curso" ? "Sin calcular" : textoNotaFinal(i.notaFinal)} />
            {i.notaAutomatica !== null && <Dato t="Nota automática (provisional)" v={textoNota(i.notaAutomatica)} />}
            <Dato
              t="Calificación del estudiante"
              v={c ? (c.noRendida ? "No rendida (0 de 100)" : `${textoNota(c.nota)} de 100${c.intentoNumero !== null ? `, con el intento ${c.intentoNumero}` : ""}`) : "Todavía sin calificar"}
            />
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">Las horas se muestran en {ETIQUETA_ZONA} ({ZONA_HORARIA}).</p>
          {!puede && <p className="mt-1 text-xs text-muted-foreground">Solo lectura: no puedes cambiar la puntuación de este intento.</p>}
        </CardContent>
      </Card>

      <section aria-labelledby="preguntas-intento" className="flex flex-col gap-3">
        <h2 id="preguntas-intento" className="text-lg font-semibold tracking-tight">
          Respuestas
        </h2>
        <ol className="flex flex-col gap-3">
          {i.preguntas.map((q) => (
            <li key={q.id}>
              <PreguntaRevision intento={i} q={q} puede={puede} onActualizado={setI} />
            </li>
          ))}
        </ol>
      </section>
    </article>
  )
}
