import { notFound, redirect } from "next/navigation"
import { AlertTriangle } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ModulePlaceholder } from "@/components/module-placeholder"
import { puedeAcceder } from "@/lib/access"
import { modoAuth } from "@/lib/auth/constants"
import { requerirSesion } from "@/lib/auth/session"
import { buscarRuta } from "@/lib/modules"

/**
 * Comprobaciones comunes de las páginas de §4: sesión y rol (experiencia de usuario; el backend
 * vuelve a validar). Devuelve null en modo demostración, donde se muestra la pantalla provisional.
 */
export async function prepararPagina(ruta: string) {
  const sesion = await requerirSesion()
  if (!puedeAcceder(ruta, sesion.rolActivo, sesion.cuenta)) redirect("/sin-acceso")
  if (modoAuth() !== "backend") return null
  // Las escrituras son del administrador (D-024); con el rol activo de coordinador, solo consulta.
  return { sesion, puedeEditar: sesion.rolActivo === "admin" }
}

export function Provisional({ ruta }: { ruta: string }) {
  const definicion = buscarRuta(ruta)
  if (!definicion) notFound()
  return <ModulePlaceholder ruta={definicion} />
}

export function ErrorCarga({ mensaje }: { mensaje: string }) {
  return (
    <Alert variant="destructive">
      <AlertTriangle />
      <AlertTitle>No se pudieron cargar los datos</AlertTitle>
      <AlertDescription>{mensaje}</AlertDescription>
    </Alert>
  )
}
