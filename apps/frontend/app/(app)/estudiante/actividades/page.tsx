import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { MisActividadesLista } from "@/components/actividades/estudiante-actividades"
import { listarMisActividades } from "@/lib/actividades/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Mis actividades" }

export default async function ActividadesPage() {
  const contexto = await prepararPagina("/estudiante/actividades")
  if (!contexto) return <Provisional ruta="/estudiante/actividades" />
  const r = await listarMisActividades()
  return (
    <>
      <PageHeader title="Mis actividades" description="Actividades publicadas en las asignaturas de tu curso. Entrega tus archivos antes del vencimiento; después ya no se aceptan envíos." />
      {r.ok ? <MisActividadesLista cursos={r.datos.cursos} ahora={new Date()} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
