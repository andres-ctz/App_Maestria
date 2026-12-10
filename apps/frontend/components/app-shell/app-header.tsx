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
    <header className="flex shrink-0 items-center gap-2 px-4 pt-4 max-md:sticky max-md:top-0 max-md:z-10 max-md:bg-background/90 max-md:pb-2 md:gap-3 md:pr-6 md:pl-2">
      <SidebarTrigger className="esmerilado size-10 rounded-full max-md:size-11" />
      <Breadcrumb className="hidden md:block">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href={inicio} />}>Inicio</BreadcrumbLink>
          </BreadcrumbItem>
          {segments.map((seg, i) => {
            const href = `/${segments.slice(0, i + 1).join("/")}`
            const title = (segments[0] === "reportes" && i === 1 ? TITULOS_REPORTE[seg] : undefined) ?? RUTAS.find((r) => r.ruta === href)?.titulo ?? titulosPorSegmento[seg] ?? seg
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
