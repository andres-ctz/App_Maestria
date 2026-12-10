"use client"

import { Fragment } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { SidebarTrigger } from "@/components/ui/sidebar"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { etiquetaId } from "@/lib/migas"
import { RUTAS, buscarRuta, titulosPorSegmento } from "@/lib/modules"
import { TITULOS_REPORTE } from "@/lib/reportes/tipos"
import { useSesion } from "@/components/providers/sesion-provider"
import { GlobalSearch } from "@/components/app-shell/global-search"
import { Notifications } from "@/components/app-shell/notifications"
import { ThemeToggle } from "@/components/app-shell/theme-toggle"
import { UserMenu } from "@/components/app-shell/user-menu"

export function AppHeader({ notificaciones = false }: { notificaciones?: boolean }) {
  const pathname = usePathname()
  const { inicio } = useSesion()
  const segments = pathname.split("/").filter(Boolean)

  return (
    <header className="sticky top-0 z-10 flex before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:bg-background/70 before:backdrop-blur-xl before:[mask-image:linear-gradient(to_bottom,black_80%,transparent)] sin-transparencia:before:bg-background sin-transparencia:before:backdrop-blur-none shrink-0 items-center gap-2 px-4 pt-4 pb-2 md:gap-3 md:pr-6 md:pl-2">
      <SidebarTrigger className="esmerilado size-10 rounded-full max-md:size-11" />
      <Breadcrumb className="hidden lg:block">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href={inicio} />}>Inicio</BreadcrumbLink>
          </BreadcrumbItem>
          {segments.map((seg, i) => {
            const href = `/${segments.slice(0, i + 1).join("/")}`
            const title = (segments[0] === "reportes" && i === 1 ? TITULOS_REPORTE[seg] : undefined) ?? RUTAS.find((r) => r.ruta === href)?.titulo ?? titulosPorSegmento[seg] ?? etiquetaId(segments, i) ?? seg
            const isLast = i === segments.length - 1
            return (
              <Fragment key={href}>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  {isLast ? (
                    <BreadcrumbPage>{title}</BreadcrumbPage>
                  ) : buscarRuta(href) ? (
                    <BreadcrumbLink render={<Link href={href} />}>{title}</BreadcrumbLink>
                  ) : (
                    <span className="text-muted-foreground">{title}</span>
                  )}
                </BreadcrumbItem>
              </Fragment>
            )
          })}
        </BreadcrumbList>
      </Breadcrumb>
      <div className="ml-auto flex flex-1 items-center justify-end gap-2 md:gap-3">
        <GlobalSearch />
        <Notifications conBackend={notificaciones} />
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  )
}
