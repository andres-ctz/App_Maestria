import { FileDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { ToneBadge } from "@/components/status/status-badge"
import { etiquetaEstadoMatricula, fechaCortaLegible, tonoEstadoMatricula, type MiMatriculaApi } from "@/lib/matriculas/tipos"

/** «Mi matrícula» con datos reales del backend (§8): estado, programa, convocatoria, fecha, código y comprobante. */
export function MiMatricula({ matriculas, className }: { matriculas: MiMatriculaApi[]; className?: string }) {
  return (
    <>
      {matriculas.map((m) => (
        <Card key={m.id} className={className}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              Mi matrícula
              <ToneBadge tone={tonoEstadoMatricula[m.estado]}>{etiquetaEstadoMatricula[m.estado]}</ToneBadge>
            </CardTitle>
            <CardDescription>
              {m.programa.nombre} · {m.convocatoria.nombre}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Dato etiqueta="Programa" valor={m.programa.nombre} />
              <Dato etiqueta="Convocatoria" valor={m.convocatoria.nombre} />
              <Dato etiqueta="Fecha de matrícula" valor={fechaCortaLegible(m.matriculadaEn)} />
              <Dato etiqueta="Código de verificación" valor={m.codigo} mono />
              {m.estado === "retirada" && m.retiradaEn && <Dato etiqueta="Fecha de retiro" valor={fechaCortaLegible(m.retiradaEn)} />}
              {m.estado === "finalizada" && m.finalizadaEn && <Dato etiqueta="Fecha de finalización" valor={fechaCortaLegible(m.finalizadaEn)} />}
            </dl>
          </CardContent>
          <CardFooter>
            <Button variant="outline" render={<a href={`/descargas/mi-matricula/${encodeURIComponent(m.id)}`} />}>
              <FileDown data-icon="inline-start" />
              Descargar comprobante
            </Button>
          </CardFooter>
        </Card>
      ))}
    </>
  )
}

function Dato({ etiqueta, valor, mono }: { etiqueta: string; valor: string; mono?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className={mono ? "text-sm font-medium tabular-nums break-all" : "text-sm font-medium"}>{valor}</dd>
    </div>
  )
}
