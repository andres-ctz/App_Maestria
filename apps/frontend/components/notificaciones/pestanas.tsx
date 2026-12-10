import { SegmentadoEnlaces } from "@/components/filtros/segmentado-enlaces"
import { etiquetaVista, hrefVista, VISTAS, VISTAS_ADMIN, type VistaNotificaciones } from "@/lib/notificaciones/tipos"

/** Pestañas de /notificaciones: enlaces reales a ?vista=… (la pestaña vive en la URL). La administración suma dos. */
export function PestanasNotificaciones({ vista, esAdmin }: { vista: VistaNotificaciones; esAdmin: boolean }) {
  const visibles = VISTAS.filter((v) => esAdmin || !VISTAS_ADMIN.includes(v))
  return <SegmentadoEnlaces etiqueta="Secciones de notificaciones" opciones={visibles.map((v) => ({ href: hrefVista(v), etiqueta: etiquetaVista[v], activa: v === vista }))} />
}
