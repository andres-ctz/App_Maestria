import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { SolicitudesPlazoBandeja } from "@/components/actividades/solicitudes-plazo"
import { solicitudesPlazo } from "@/lib/actividades/plazos-api"
import { ESTADOS_SOLICITUD, type EstadoSolicitudPlazoApi } from "@/lib/actividades/plazos"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"

export const metadata: Metadata = { title: "Extensiones y reaperturas" }

/** Bandeja de administración (D-168): solicitudes de más plazo de los programas que la sesión alcanza. El backend filtra el alcance. */
export default async function SolicitudesPlazoPage({ searchParams }: { searchParams: Promise<{ estado?: string | string[] }> }) {
  const contexto = await prepararPagina("/solicitudes-plazo")
  if (!contexto) return <Provisional ruta="/solicitudes-plazo" />
  // El filtro viaja al backend: así el tope de la consulta no oculta solicitudes de otro estado (p. ej. pendientes antiguas).
  const { estado: pedido } = await searchParams
  const valor = Array.isArray(pedido) ? pedido[0] : pedido
  const estado = ESTADOS_SOLICITUD.find((e) => e === valor) as EstadoSolicitudPlazoApi | undefined
  const filtro = valor === "todas" ? "todas" : (estado ?? "pendiente")
  const r = await solicitudesPlazo(filtro === "todas" ? undefined : filtro)
  return (
    <>
      <PageHeader title="Extensiones y reaperturas" description="Solicitudes de más plazo que hacen los tutores. Aprueba o rechaza cada una; solo cambia el plazo, nunca los intentos." />
      {r.ok ? <SolicitudesPlazoBandeja solicitudes={r.datos.solicitudes} filtro={filtro} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
