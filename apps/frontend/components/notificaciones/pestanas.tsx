import Link from "next/link"
import { Button } from "@/components/ui/button"
import { etiquetaVista, hrefVista, VISTAS, VISTAS_ADMIN, type VistaNotificaciones } from "@/lib/notificaciones/tipos"

/** Pestañas de /notificaciones: enlaces reales a ?vista=… (la pestaña vive en la URL). La administración suma dos. */
export function PestanasNotificaciones({ vista, esAdmin }: { vista: VistaNotificaciones; esAdmin: boolean }) {
  const visibles = VISTAS.filter((v) => esAdmin || !VISTAS_ADMIN.includes(v))
  return (
    <nav aria-label="Secciones de notificaciones" className="flex flex-wrap gap-2">
      {visibles.map((v) => (
        <Button key={v} variant={v === vista ? "secondary" : "outline"} className="min-h-11" render={<Link href={hrefVista(v)} aria-current={v === vista ? "page" : undefined} />}>
          {etiquetaVista[v]}
        </Button>
      ))}
    </nav>
  )
}
