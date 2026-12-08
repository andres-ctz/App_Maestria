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
        <SidebarInset>
          <AppHeader notificaciones={modoAuth() === "backend"} />
          <main className="flex flex-1 flex-col gap-6 p-4 md:p-6 lg:p-8">{children}</main>
        </SidebarInset>
      </SidebarProvider>
    </SesionProvider>
  )
}
