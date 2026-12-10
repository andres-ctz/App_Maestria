import type { Metadata } from "next"
import Link from "next/link"
import { PageHeader } from "@/components/page-header"
import { BandaSiguiente } from "@/components/siguiente/banda-siguiente"
import { siguientePostulante } from "@/components/siguiente/logica"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { MisOfertas } from "@/components/admisiones/mis-ofertas"
import { MisPostulaciones } from "@/components/postulaciones/mis-postulaciones"
import { Button } from "@/components/ui/button"
import { listarMisOfertas } from "@/lib/admisiones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { listarMisPostulaciones } from "@/lib/postulaciones/api"

export const metadata: Metadata = { title: "Mis postulaciones" }

export default async function MisPostulacionesPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const contexto = await prepararPagina("/postulante/postulaciones")
  if (!contexto) return <Provisional ruta="/postulante/postulaciones" />
  const [{ p }, r, ofertas] = await Promise.all([searchParams, listarMisPostulaciones(), listarMisOfertas()])
  return (
    <>
      <PageHeader
        title="Mis postulaciones"
        description="Sube los documentos que pide cada convocatoria y envía tu postulación antes del cierre."
        actions={
          <Button variant="outline" render={<Link href="/catalogo" />}>
            Ver convocatorias
          </Button>
        }
      />
      {r.ok && <BandaSiguiente datos={siguientePostulante(r.datos, new Date())} />}
      {/* Si las ofertas no cargan, la página sigue funcionando: se vuelven a pedir al recargar. */}
      {ofertas.ok ? (
        <MisOfertas ofertas={ofertas.datos} />
      ) : (
        <Alert>
          <AlertTitle>No pudimos comprobar tus ofertas de vacante</AlertTitle>
          <AlertDescription>Recarga la página en unos minutos para ver si tienes alguna pendiente.</AlertDescription>
        </Alert>
      )}
      {r.ok ? <MisPostulaciones postulaciones={r.datos} inicial={p} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
