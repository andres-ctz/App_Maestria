"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { Menu } from "lucide-react"
import { ThemeToggle } from "@/components/app-shell/theme-toggle"
import { Button } from "@/components/ui/button"
import { ContenedorGota } from "@/components/ui/gota"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { seccionActiva, seccionesPortada, seccionesSinEnlace } from "@/lib/portada/secciones"
import { cn } from "@/lib/utils"

/**
 * Barra propia de la portada: cápsula de vidrio fija arriba. La sección visible se marca con la gota. En pantallas
 * pequeñas los enlaces pasan a una hoja de vidrio.
 */
export function BarraPortada({ marca }: { marca: React.ReactNode }) {
  const [activa, setActiva] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)

  useEffect(() => {
    let cuadro = 0
    const medir = () => {
      const posiciones = [...seccionesPortada.map((s) => s.id), ...seccionesSinEnlace].flatMap((id) => {
        const el = document.getElementById(id)
        return el ? [{ id, arriba: el.getBoundingClientRect().top }] : []
      })
      setActiva(seccionActiva(posiciones, window.innerHeight * 0.4))
    }
    const alDesplazar = () => {
      cancelAnimationFrame(cuadro)
      cuadro = requestAnimationFrame(medir)
    }
    medir()
    window.addEventListener("scroll", alDesplazar, { passive: true })
    window.addEventListener("resize", alDesplazar)
    return () => {
      cancelAnimationFrame(cuadro)
      window.removeEventListener("scroll", alDesplazar)
      window.removeEventListener("resize", alDesplazar)
    }
  }, [])

  return (
    <header className="fixed inset-x-3 top-3 z-40 md:inset-x-8">
      <div className="vidrio mx-auto flex max-w-6xl items-center gap-2 rounded-capsula py-2 pr-2 pl-4 sm:pl-5">
        <Link href="/" aria-label="Inicio" className="min-w-0 shrink rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:[&_.text-xs]:hidden [&_.text-xs]:truncate [&_span]:truncate">
          {marca}
        </Link>

        <nav aria-label="Secciones de la portada" className="mx-auto hidden lg:block">
          <ContenedorGota className="flex items-center gap-1 rounded-capsula p-1">
            {seccionesPortada.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                data-active={activa === s.id}
                aria-current={activa === s.id ? "location" : undefined}
                className="rounded-capsula px-4 py-2 text-sm font-medium text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[active=true]:text-(--gota-texto)"
              >
                {s.etiqueta}
              </a>
            ))}
          </ContenedorGota>
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2 lg:ml-0">
          <ThemeToggle />
          <Button variant="outline" className="hidden h-10 px-4 sm:inline-flex" render={<Link href="/login" />}>
            Iniciar sesión
          </Button>
          <Button className="hidden h-10 px-4 sm:inline-flex" render={<Link href="/registro" />}>
            Crear cuenta
          </Button>
          <Sheet open={menu} onOpenChange={setMenu}>
            <SheetTrigger render={<Button variant="ghost" size="icon" className={cn("esmerilado size-11 rounded-full lg:hidden")} aria-label="Abrir el menú" />}>
              <Menu />
            </SheetTrigger>
            <SheetContent side="right" className="p-0">
              <SheetHeader className="p-5 pb-2">
                <SheetTitle className="text-lg">Menú</SheetTitle>
                <SheetDescription>Ve a una sección de la página o entra a tu cuenta.</SheetDescription>
              </SheetHeader>
              <nav aria-label="Secciones de la portada" className="flex flex-col gap-1 px-3">
                {seccionesPortada.map((s) => (
                  <SheetClose
                    key={s.id}
                    render={<a href={`#${s.id}`} aria-current={activa === s.id ? "location" : undefined} />}
                    className={cn(
                      "flex min-h-12 items-center rounded-capsula px-4 text-base font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      activa === s.id ? "bg-(--gota-liquido-fin) text-(--gota-texto)" : "text-foreground hover:bg-muted",
                    )}
                  >
                    {s.etiqueta}
                  </SheetClose>
                ))}
              </nav>
              <div className="mt-auto flex flex-col gap-2 p-5">
                <Button size="lg" className="h-11" render={<Link href="/registro" />}>
                  Crear cuenta
                </Button>
                <Button size="lg" variant="outline" className="h-11" render={<Link href="/login" />}>
                  Iniciar sesión
                </Button>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}
