import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { BandejaNotificaciones } from "@/components/notificaciones/bandeja"
import { ConfiguracionNotificaciones } from "@/components/notificaciones/configuracion"
import { HistorialNotificaciones } from "@/components/notificaciones/historial"
import { PestanasNotificaciones } from "@/components/notificaciones/pestanas"
import { PreferenciasNotificaciones } from "@/components/notificaciones/preferencias"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { configuracionNotificacionesAction, historialNotificacionesAction } from "@/lib/notificaciones/actions"
import { filtroHistorialDeConsulta, listarNotificaciones, obtenerPreferencias, paginaDeConsulta, soloNoLeidasDeConsulta, TAMANO_PAGINA, vistaDeConsulta } from "@/lib/notificaciones/api"

export const metadata: Metadata = { title: "Notificaciones" }

type Consulta = Record<string, string | string[] | undefined>

/** Notificaciones (§14, D-290…D-305): bandeja y preferencias para todos; configuración e historial, solo administración (D-304). La pestaña viaja en la URL. */
export default async function NotificacionesPage({ searchParams }: { searchParams: Promise<Consulta> }) {
  const contexto = await prepararPagina("/notificaciones")
  if (!contexto) return <Provisional ruta="/notificaciones" />
  const q = await searchParams
  const esAdmin = contexto.sesion.rolActivo === "admin"
  const vista = vistaDeConsulta(q.vista, esAdmin)

  let contenido: React.ReactNode
  if (vista === "preferencias") {
    const r = await obtenerPreferencias()
    contenido = r.ok ? <PreferenciasNotificaciones preferencias={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />
  } else if (vista === "configuracion") {
    const r = await configuracionNotificacionesAction()
    contenido = r.ok ? <ConfiguracionNotificaciones categorias={r.datos} /> : <ErrorCarga mensaje={r.mensaje} />
  } else if (vista === "historial") {
    const filtro = filtroHistorialDeConsulta(q)
    const r = await historialNotificacionesAction(filtro)
    contenido = r.ok ? <HistorialNotificaciones pagina={r.datos} filtro={filtro} /> : <ErrorCarga mensaje={r.mensaje} />
  } else {
    const soloNoLeidas = soloNoLeidasDeConsulta(q["sin-leer"])
    const pagina = paginaDeConsulta(Array.isArray(q.pagina) ? q.pagina[0] : q.pagina)
    const r = await listarNotificaciones({ soloNoLeidas, pagina, tamano: TAMANO_PAGINA })
    contenido = r.ok ? <BandejaNotificaciones pagina={r.datos} soloNoLeidas={soloNoLeidas} /> : <ErrorCarga mensaje={r.mensaje} />
  }

  return (
    <>
      <PageHeader title="Notificaciones" description="Avisos de la plataforma sobre tus trámites y tu curso. Al abrir una notificación se marca como leída y te lleva al asunto." />
      <div className="flex flex-col gap-6">
        <PestanasNotificaciones vista={vista} esAdmin={esAdmin} />
        {contenido}
      </div>
    </>
  )
}
