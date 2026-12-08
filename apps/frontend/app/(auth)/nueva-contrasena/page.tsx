import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { NuevaContrasena } from "@/components/auth/contrasena-forms"
import { modoAuth } from "@/lib/auth/constants"

export const metadata: Metadata = { title: "Crear contraseña" }

/**
 * Página del enlace que llega por correo: activar una cuenta institucional o recuperar la contraseña.
 * El backend decide si el enlace sirve; aquí solo se descarta lo que no tiene forma de token.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  if (modoAuth() !== "backend") redirect("/login")
  const { token } = await searchParams
  const valido = token && /^[A-Za-z0-9_-]{20,200}$/.test(token) ? token : undefined
  return <NuevaContrasena token={valido} />
}
