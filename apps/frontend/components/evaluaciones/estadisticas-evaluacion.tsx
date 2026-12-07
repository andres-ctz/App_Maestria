import { LOCALE } from "@/lib/config/region"
import Link from "next/link"
import { Info } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToneBadge } from "@/components/status/status-badge"
import { TipoBadge, claseEnlace, ErrorFormulario } from "@/components/evaluaciones/comunes"
import { SIN_DATO, hayDatosDePreguntas, textoConteo, textoNota2, textoTasa } from "@/lib/evaluaciones/estadisticas"
import { etiquetaGrupoIntento } from "@/lib/evaluaciones/grupos"
import { type EstadisticasEvaluacionApi, type PreguntaEstadisticaApi } from "@/lib/evaluaciones/tipos"

function Tarjeta({ titulo, valor, nota }: { titulo: string; valor: string; nota?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md border p-3">
      <dt className="text-xs text-muted-foreground">{titulo}</dt>
      <dd className="text-xl font-semibold tabular-nums">{valor}</dd>
      {nota && <dd className="text-xs text-muted-foreground">{nota}</dd>}
    </div>
  )
}

const entero = (n: number) => n.toLocaleString(LOCALE)

/** Detalle de los conteos de una pregunta, en texto (no solo color). */
function textoDetalle(p: PreguntaEstadisticaApi) {
  const partes = [`${p.correctas} correctas`, `${p.parciales} parciales`, `${p.incorrectas} incorrectas`, `${p.sinResponder} sin responder`]
  if (p.porRevisar > 0) partes.push(`${p.porRevisar} por revisar`)
  return partes.join(" · ")
}

function Origen({ p }: { p: PreguntaEstadisticaApi }) {
  return p.origen === "grupo" && p.grupo ? <ToneBadge tone="info">{etiquetaGrupoIntento(p.grupo)}</ToneBadge> : <ToneBadge tone="neutral">Fija</ToneBadge>
}

/** Tabla en escritorio y lista en móvil: el mismo contenido, sin gráficos. `clave` decide qué tasa se destaca. */
function RankingPreguntas({ id, titulo, preguntas, clave }: { id: string; titulo: string; preguntas: PreguntaEstadisticaApi[]; clave: "tasaError" | "tasaAcierto" }) {
  const etiquetaTasa = clave === "tasaError" ? "Tasa de error" : "Tasa de acierto"
  const filas = preguntas.filter((p) => p.presentada > 0)
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="text-sm font-medium">
        {titulo}
      </h3>
      {filas.length === 0 ? (
        <p className="text-sm text-muted-foreground">{SIN_DATO} Todavía no hay respuestas que contar.</p>
      ) : (
        <>
          <div className="hidden md:block">
            <Table aria-labelledby={id}>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Pregunta</TableHead>
                  <TableHead scope="col">Origen</TableHead>
                  <TableHead scope="col" className="text-right">
                    {etiquetaTasa}
                  </TableHead>
                  <TableHead scope="col">Respuestas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filas.map((p, i) => (
                  <TableRow key={`${p.preguntaId}-${p.version}-${i}`}>
                    <TableCell className="max-w-xs whitespace-normal">
                      <span className="line-clamp-2 break-words">{p.enunciado}</span>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="flex flex-wrap gap-1">
                        <TipoBadge tipo={p.tipo} />
                        <Origen p={p} />
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{textoTasa(p[clave])}</TableCell>
                    <TableCell className="whitespace-normal text-xs">
                      <span className="font-medium tabular-nums">{textoConteo(p)} correctas</span>
                      <br />
                      <span className="text-muted-foreground">{textoDetalle(p)}</span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ol aria-labelledby={id} className="flex flex-col gap-2 md:hidden">
            {filas.map((p, i) => (
              <li key={`${p.preguntaId}-${p.version}-${i}`} className="flex min-w-0 flex-col gap-1.5 rounded-md border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium tabular-nums">
                    {etiquetaTasa}: {textoTasa(p[clave])}
                  </span>
                  <TipoBadge tipo={p.tipo} />
                  <Origen p={p} />
                </div>
                <p className="line-clamp-3 text-sm break-words">{p.enunciado}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {textoConteo(p)} correctas ({textoDetalle(p)})
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}

/**
 * Estadísticas de una evaluación (D-233…D-244), solo lectura: sirve igual al tutor y a la gestión.
 * Las cifras son provisionales hasta que se publican las calificaciones.
 */
export function SeccionEstadisticas({ datos, error }: { datos: EstadisticasEvaluacionApi | null; error: string | null }) {
  const r = datos?.resumen
  const hayPreguntas = datos ? hayDatosDePreguntas(datos.preguntas) : false
  return (
    <Card id="estadisticas" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>
          <h2>Estadísticas</h2>
        </CardTitle>
        <CardDescription>Notas finales de los estudiantes de la evaluación y preguntas con más errores y más aciertos. Son solo de consulta.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && <ErrorFormulario id="estadisticas-error" mensaje={error} />}
        {datos && r && (
          <>
            {r.provisional && (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <ToneBadge tone="warning">Provisional hasta publicar</ToneBadge>
                <span className="text-muted-foreground">Las calificaciones aún no se publican: las cifras pueden cambiar.</span>
              </p>
            )}
            {r.calificadas === 0 && (
              <Alert role="note">
                <Info />
                <AlertDescription>Aún no hay calificaciones confirmadas: el resumen aparecerá cuando se califique a los estudiantes.</AlertDescription>
              </Alert>
            )}
            {r.calificadas > 0 && (
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              <Tarjeta titulo="Promedio" valor={textoNota2(r.promedio)} nota={`${entero(r.calificadas)} de ${entero(r.esperados)} con nota`} />
              <Tarjeta titulo="Nota máxima" valor={textoNota2(r.notaMaxima)} />
              <Tarjeta titulo="Nota mínima" valor={textoNota2(r.notaMinima)} />
              <Tarjeta titulo={`Aprobados (≥ ${r.notaMinimaAprobacion})`} valor={entero(r.aprobados)} />
              <Tarjeta titulo="No aprobados" valor={entero(r.noAprobados)} nota="Incluye «No rendida»" />
              <Tarjeta titulo="No rendida" valor={entero(r.noRendidas)} />
              <Tarjeta titulo="Sin calificar" valor={entero(r.sinCalificacion)} />
            </dl>
            )}
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <Link href="#estudiantes-y-calificaciones" className={`${claseEnlace} inline-flex min-h-11 items-center sm:min-h-0`}>
                Ver estudiantes y calificaciones
              </Link>
              <Link href="#intentos" className={`${claseEnlace} inline-flex min-h-11 items-center sm:min-h-0`}>
                Ver los intentos
              </Link>
            </p>
            {!hayPreguntas && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Info className="size-4 shrink-0" aria-hidden />
                Todavía no hay respuestas por pregunta ({SIN_DATO}). Aparecerán cuando los estudiantes rindan la evaluación.
              </p>
            )}
            {hayPreguntas && (
              <>
                <RankingPreguntas id="estadisticas-errores" titulo="Más errores" preguntas={datos.masErrores} clave="tasaError" />
                <RankingPreguntas id="estadisticas-aciertos" titulo="Más aciertos" preguntas={datos.masAciertos} clave="tasaAcierto" />
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
