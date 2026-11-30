import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { VerificarCorreo } from "@/components/auth/verificar-correo"
import { ModulePlaceholder } from "@/components/module-placeholder"
import { modoAuth } from "@/lib/auth/constants"
import { buscarRuta } from "@/lib/modules"

export const metadata: Metadata = { title: "Verificar correo" }

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  if (modoAuth() === "backend") {
    const { token } = await searchParams
    // Solo se acepta un token con forma razonable; el backend hace la validación real.
    const valido = token && /^[A-Za-z0-9_-]{20,200}$/.test(token) ? token : undefined
    return <VerificarCorreo token={valido} />
  }
  const ruta = buscarRuta("/verificar-correo")
  if (!ruta) notFound()
  return <ModulePlaceholder ruta={ruta} volver={{ href: "/login", etiqueta: "Volver a iniciar sesión" }} />
}
