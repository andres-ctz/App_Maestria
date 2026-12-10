import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { BrandServidor } from "@/components/brand-servidor"
import { ThemeToggle } from "@/components/app-shell/theme-toggle"
import { PanelLateral } from "@/components/auth/panel-lateral"
import { TarjetaViva } from "@/components/auth/tarjeta-viva"
import { CausticasPortada } from "@/components/portada/causticas-portada"
import { Button } from "@/components/ui/button"
import { modoAuth } from "@/lib/auth/constants"
import { ZONA_HORARIA } from "@/lib/config/region"
import { listarCatalogo } from "@/lib/convocatorias/api"
import type { ConvocatoriaPublica } from "@/lib/convocatorias/tipos"
import { convocatoriasVigentes } from "@/lib/portada/resumen"

/** Placa de vidrio claro: las tarjetas de los formularios suben a la capa superior sobre las cáusticas. */
const PLACA_DE_VIDRIO = [
  "[&_[data-slot=card]]:bg-(--superficie-vidrio)! [&_[data-slot=card]]:backdrop-blur-[22px] [&_[data-slot=card]]:backdrop-saturate-[1.6]",
  "[&_[data-slot=card]]:shadow-[inset_0_1px_0_var(--brillo-especular),var(--sombra-3)] [&_[data-slot=card]]:rounded-capa",
  "[&_[data-slot=card]]:[--card-spacing:--spacing(6)] sm:[&_[data-slot=card]]:[--card-spacing:--spacing(7)]",
  "sin-transparencia:[&_[data-slot=card]]:bg-(--superficie-opaca)! sin-transparencia:[&_[data-slot=card]]:backdrop-filter-none",
].join(" ")

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // Convocatorias reales para el abanico (catálogo público, solo lectura). Sin backend o con error quedan los ejemplos.
  let vigentes: ConvocatoriaPublica[] = []
  if (modoAuth() === "backend") {
    const r = await listarCatalogo()
    if (r.ok) vigentes = convocatoriasVigentes(r.datos.convocatorias)
  }
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_HORARIA }).format(new Date())

  return (
    <main className="relative flex min-h-svh flex-col overflow-x-clip">
      <CausticasPortada />
      <div aria-hidden className="acceso-reticula pointer-events-none fixed inset-0 -z-10 hidden lg:block" />
      <header className="mx-auto flex w-full max-w-[76rem] items-center justify-between gap-3 px-4 pt-4 md:px-8 md:pt-6">
        <BrandServidor />
        <div className="flex shrink-0 items-center gap-1.5">
          <Button variant="outline" size="sm" render={<Link href="/" />} aria-label="Volver al inicio">
            <ArrowLeft data-icon="inline-start" />
            <span className="max-sm:sr-only">Volver al inicio</span>
          </Button>
          <ThemeToggle />
        </div>
      </header>
      <div className="mx-auto grid w-full max-w-[76rem] flex-1 content-start items-start gap-6 px-4 py-6 md:px-8 md:py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,29rem)] lg:content-center lg:items-center lg:gap-16 xl:gap-24">
        <PanelLateral vigentes={vigentes} hoy={hoy} />
        <div className={`mx-auto w-full max-w-xl lg:max-w-none ${PLACA_DE_VIDRIO}`}>
          <TarjetaViva>{children}</TarjetaViva>
        </div>
      </div>
    </main>
  )
}
