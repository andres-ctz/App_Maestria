import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { RecuperarContrasena } from "@/components/auth/contrasena-forms"
import { ModulePlaceholder } from "@/components/module-placeholder"
import { modoAuth } from "@/lib/auth/constants"
import { buscarRuta } from "@/lib/modules"

export const metadata: Metadata = { title: "Recuperar contraseña" }

/** Recuperación por correo (v0.3 §2.8). Requiere el backend: en demostración no hay contraseñas. */
export default async function Page() {
  await connection()
  if (modoAuth() === "backend") return <RecuperarContrasena />
  const ruta = buscarRuta("/recuperar-contrasena")
  if (!ruta) notFound()
  return <ModulePlaceholder ruta={ruta} volver={{ href: "/login", etiqueta: "Volver a iniciar sesión" }} />
}
