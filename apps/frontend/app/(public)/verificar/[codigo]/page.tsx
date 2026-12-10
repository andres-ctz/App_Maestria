import type { Metadata } from "next"
import Link from "next/link"
import { connection } from "next/server"
import { CircleAlert, CircleCheck } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { ToneBadge } from "@/components/status/status-badge"
import { modoAuth } from "@/lib/auth/constants"
import { verificarMatricula } from "@/lib/matriculas/api"
import { PATRON_CODIGO, etiquetaEstadoMatricula, tonoEstadoMatricula } from "@/lib/matriculas/tipos"

export const metadata: Metadata = { title: "Verificar comprobante", robots: { index: false, follow: false } }

/**
 * Verificación pública de un comprobante de matrícula (D-066, D-074). Sin sesión: muestra solo si es
 * válido y su estado, programa, convocatoria y fecha. Nunca datos personales.
 */
export default async function VerificarCodigoPage({ params }: { params: Promise<{ codigo: string }> }) {
  await connection()
  const { codigo } = await params
  // Con la sesión de demostración no hay backend al que preguntar.
  const r = modoAuth() === "backend" && PATRON_CODIGO.test(codigo) ? await verificarMatricula(codigo) : null

  return (
    <div className="flex max-w-xl flex-col gap-4 pt-2 md:pt-6">
      {r?.ok ? (
        <Card className="rounded-capa">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 font-display text-xl">
              <CircleCheck className="size-7 text-success" aria-hidden />
              Comprobante válido
            </CardTitle>
            <CardDescription>Esta matrícula está registrada en el sistema.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">Estado</dt>
                <dd>
                  <ToneBadge tone={tonoEstadoMatricula[r.datos.estado]}>{etiquetaEstadoMatricula[r.datos.estado]}</ToneBadge>
                </dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">Fecha de matrícula</dt>
                <dd className="text-sm font-medium tabular-nums">{r.datos.fechaMatricula}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">Programa</dt>
                <dd className="text-sm font-medium">{r.datos.programa}</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">Convocatoria</dt>
                <dd className="text-sm font-medium">{r.datos.convocatoria}</dd>
              </div>
            </dl>
          </CardContent>
          <CardFooter>
            <p className="text-xs text-muted-foreground">Por privacidad, esta página no muestra datos personales.</p>
          </CardFooter>
        </Card>
      ) : r && r.estado !== 404 && r.estado !== 400 ? (
        <Alert variant="destructive" role="alert">
          <CircleAlert />
          <AlertTitle>No se pudo verificar ahora</AlertTitle>
          <AlertDescription>
            {r.estado === 429 ? "Hiciste demasiadas consultas seguidas. Espera un minuto e inténtalo de nuevo." : "El servicio no responde en este momento. Inténtalo de nuevo en unos minutos."}
          </AlertDescription>
        </Alert>
      ) : (
        <Alert variant="destructive" role="alert">
          <CircleAlert />
          <AlertTitle>Comprobante no encontrado</AlertTitle>
          <AlertDescription>No existe un comprobante con ese código. Revisa que lo hayas escrito completo, tal como aparece en el documento.</AlertDescription>
        </Alert>
      )}
      <div>
        <Button variant="outline" render={<Link href="/verificar" />}>
          Verificar otro código
        </Button>
      </div>
    </div>
  )
}
