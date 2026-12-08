import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToneBadge } from "@/components/status/status-badge"
import { RiesgoEstudiante } from "@/components/seguimiento/riesgo"
import { SeccionIndicadores } from "@/components/seguimiento/indicadores"
import { ListaCompromisos, ListaRegistros } from "@/components/seguimiento/vistas"
import { enlacesEstudiante, type CursoMiSeguimientoApi } from "@/lib/seguimiento/tipos"

/**
 * «Mi seguimiento» (§2.3, D-283): indicadores factuales propios (§13.2), compromisos con su historial y los contactos y seguimientos propios. No muestra
 * observaciones internas, registros anulados ni autoría. Muestra su progreso y su nivel de riesgo (D-392).
 */
export function MiSeguimiento({ cursos }: { cursos: CursoMiSeguimientoApi[] }) {
  if (cursos.length === 0) return null
  return (
    <>
      {cursos.map((c) => (
        <Card key={c.matriculaId}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <h2>Mi seguimiento</h2>
              {c.soloLectura && <ToneBadge tone="neutral">Solo lectura</ToneBadge>}
            </CardTitle>
            <CardDescription className="break-words">{c.curso.nombre}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <RiesgoEstudiante riesgo={c.riesgo} id={c.matriculaId} />
            {c.indicadores && (
              <section className="flex flex-col gap-3" aria-labelledby={`avance-${c.matriculaId}`}>
                <h3 id={`avance-${c.matriculaId}`} className="text-sm font-medium">
                  Tu avance en el curso
                </h3>
                <p className="text-sm text-muted-foreground">Un resumen para que sepas qué sigue. Si algo no cuadra, escribe a tu tutor.</p>
                <SeccionIndicadores indicadores={c.indicadores} enlaces={enlacesEstudiante} propio />
              </section>
            )}
            <div className="grid gap-6 lg:grid-cols-2">
              <section className="flex flex-col gap-3" aria-labelledby={`compromisos-${c.matriculaId}`}>
                <h3 id={`compromisos-${c.matriculaId}`} className="text-sm font-medium">
                  Compromisos
                </h3>
                <ListaCompromisos compromisos={c.compromisos} mostrarAutor={false} vacio="No tienes compromisos." />
              </section>
              <section className="flex flex-col gap-3" aria-labelledby={`contactos-${c.matriculaId}`}>
                <h3 id={`contactos-${c.matriculaId}`} className="text-sm font-medium">
                  Contactos y seguimientos
                </h3>
                <ListaRegistros registros={c.registros} mostrarAutor={false} vacio="Todavía no hay contactos registrados." />
              </section>
            </div>
          </CardContent>
        </Card>
      ))}
    </>
  )
}
