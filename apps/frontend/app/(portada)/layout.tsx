import { BrandServidor } from "@/components/brand-servidor"
import { BarraPortada } from "@/components/portada/barra-portada"
import { CausticasPortada } from "@/components/portada/causticas-portada"

/** Marco de la portada pública «/»: cáusticas propias y barra de navegación propia (no usa la cabecera de las demás páginas públicas). */
export default function PortadaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="portada relative flex min-h-svh flex-col">
      <CausticasPortada />
      <BarraPortada marca={<BrandServidor />} />
      {children}
    </div>
  )
}
