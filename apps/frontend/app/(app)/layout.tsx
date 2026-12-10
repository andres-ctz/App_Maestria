import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { AppSidebar } from "@/components/app-shell/app-sidebar"
import { AppHeader } from "@/components/app-shell/app-header"
import { SesionProvider } from "@/components/providers/sesion-provider"
import { modoAuth } from "@/lib/auth/constants"
import { listarCuentasDemo } from "@/lib/auth/auth-service"
import { requerirSesion } from "@/lib/auth/session"
import { obtenerConfiguracionPublica } from "@/lib/institucion/publica"

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sesion = await requerirSesion()
  const marca = await obtenerConfiguracionPublica()

  return (
    <SesionProvider cuenta={sesion.cuenta} rolActivo={sesion.rolActivo} cuentasDemo={listarCuentasDemo()}>
      <SidebarProvider>
        <AppSidebar marca={marca} />
        <SidebarInset className="bg-transparent">
          <AppHeader notificaciones={modoAuth() === "backend"} />
          <main className="flex flex-1 flex-col gap-6 p-4 md:pt-4 md:pr-6 md:pb-6 md:pl-2">{children}</main>
        </SidebarInset>
      </SidebarProvider>
    </SesionProvider>
  )
}
