"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"
import { construirNavegacion } from "@/lib/navigation"
import { MarcaLogotipo, type Marca } from "@/components/brand"
import { useSesion } from "@/components/providers/sesion-provider"
import { ContenedorGota } from "@/components/ui/gota"

export function AppSidebar({ marca }: { marca: Marca }) {
  const pathname = usePathname()
  const { role, user, inicio } = useSesion()
  const sections = construirNavegacion(role, user)
  const hrefs = sections.flatMap((s) => s.items.map((i) => i.href))

  // Un elemento está activo si la ruta coincide o es un hijo suyo, salvo que otro elemento del menú coincida mejor.
  const isActive = (href: string) => {
    if (pathname === href) return true
    if (!pathname.startsWith(`${href}/`)) return false
    return !hrefs.some((h) => h !== href && h.length > href.length && (pathname === h || pathname.startsWith(`${h}/`)))
  }

  return (
    <Sidebar collapsible="icon" variant="floating">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href={inicio} />} tooltip={marca.nombre}>
              {marca.logotipo ? (
                <MarcaLogotipo marca={marca} className="size-8 shrink-0" />
              ) : (
                <div
                  aria-hidden
                  className="size-8 shrink-0 rounded-xl bg-[radial-gradient(circle_at_30%_25%,white_0_8%,oklch(from_var(--primary)_calc(l+0.2)_c_h)_22%,var(--primary)_70%)] shadow-[0_6px_14px_-6px_var(--primary)]"
                />
              )}
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate text-[0.9375rem] font-semibold">{marca.nombre}</span>
                {marca.unidad && <span className="truncate text-xs text-muted-foreground">{marca.unidad}</span>}
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {/* Una sola gota para todas las secciones: fluye también entre grupos (eje vertical). */}
        <ContenedorGota eje="vertical">
        {sections.map((section) => (
          <SidebarGroup key={section.label}>
            <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {section.items.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      isActive={isActive(item.href)}
                      aria-current={isActive(item.href) ? "page" : undefined}
                      tooltip={item.title}
                      render={<Link href={item.href} />}
                    >
                      <item.icon />
                      <span>{item.title}</span>
                    </SidebarMenuButton>
                    {item.badge && <SidebarMenuBadge>{item.badge}</SidebarMenuBadge>}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
        </ContenedorGota>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
