import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { CalificacionesAdmin } from "@/components/calificaciones/calificaciones-admin"
import { listarPlantillas } from "@/lib/calificaciones/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { TEXTO_ESCALA } from "@/lib/config/calificaciones"

export const metadata: Metadata = { title: "Calificaciones" }

export default async function CalificacionesPage() {
  const contexto = await prepararPagina("/calificaciones")
  if (!contexto) return <Provisional ruta="/calificaciones" />
  const r = await listarPlantillas()
  return (
    <>
      <PageHeader title="Calificaciones" description={`Plantillas institucionales de calificación. ${TEXTO_ESCALA}.`} />
      {r.ok ? <CalificacionesAdmin plantillas={r.datos.plantillas} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
