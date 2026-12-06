import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { BandejaNotificaciones } from "@/components/notificaciones/bandeja"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { listarNotificaciones, paginaDeConsulta, soloNoLeidasDeConsulta, TAMANO_PAGINA } from "@/lib/notificaciones/api"

export const metadata: Metadata = { title: "Notificaciones" }

type Consulta = { "sin-leer"?: string | string[]; pagina?: string | string[] }

/** Bandeja de la persona (§14, D-290…D-305): cualquier rol, solo lo suyo. Filtro y página viajan en la URL. */
export default async function NotificacionesPage({ searchParams }: { searchParams: Promise<Consulta> }) {
  const contexto = await prepararPagina("/notificaciones")
  if (!contexto) return <Provisional ruta="/notificaciones" />
  const q = await searchParams
  const soloNoLeidas = soloNoLeidasDeConsulta(q["sin-leer"])
  const pagina = paginaDeConsulta(Array.isArray(q.pagina) ? q.pagina[0] : q.pagina)
  const r = await listarNotificaciones({ soloNoLeidas, pagina, tamano: TAMANO_PAGINA })
  return (
    <>
      <PageHeader title="Notificaciones" description="Avisos de la plataforma sobre tus trámites y tu curso. Al abrir una notificación se marca como leída y te lleva al asunto." />
      {r.ok ? <BandejaNotificaciones pagina={r.datos} soloNoLeidas={soloNoLeidas} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
