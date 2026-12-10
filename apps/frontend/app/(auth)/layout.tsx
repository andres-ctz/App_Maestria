import { BrandServidor } from "@/components/brand-servidor"
import { ThemeToggle } from "@/components/app-shell/theme-toggle"
import { CausticasIntensas } from "@/components/publico/causticas"

/** Placa de vidrio claro: las tarjetas de los formularios suben a la capa superior sobre las cáusticas. */
const PLACA_DE_VIDRIO = [
  "[&_[data-slot=card]]:bg-(--superficie-vidrio)! [&_[data-slot=card]]:backdrop-blur-[22px] [&_[data-slot=card]]:backdrop-saturate-[1.6]",
  "[&_[data-slot=card]]:shadow-3 [&_[data-slot=card]]:rounded-capa",
  "sin-transparencia:[&_[data-slot=card]]:bg-(--superficie-opaca)! sin-transparencia:[&_[data-slot=card]]:backdrop-filter-none",
].join(" ")

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-svh flex-col gap-8 p-4 md:p-8 lg:px-14">
      <CausticasIntensas />
      <header className="flex items-center justify-between gap-3">
        <BrandServidor />
        <ThemeToggle />
      </header>
      <div className="grid flex-1 content-start items-start gap-6 lg:content-normal lg:items-center lg:gap-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)]">
        <div className="flex max-w-xl flex-col gap-5">
          <p className="font-display text-[2.25rem] leading-[1.1] font-semibold tracking-tight text-balance lg:text-5xl lg:leading-[1.08] xl:text-6xl">Prepárate para tu maestría.</p>
          <p className="hidden max-w-md text-lg text-muted-foreground text-pretty lg:block">Postula, entrega tus documentos y sigue tu proceso en un solo lugar.</p>
        </div>
        <div className={`flex w-full max-w-xl flex-col gap-4 justify-self-center lg:justify-self-end ${PLACA_DE_VIDRIO}`}>{children}</div>
      </div>
    </main>
  )
}
