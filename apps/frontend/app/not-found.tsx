import Link from "next/link"
import { FileQuestion } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { rutaInicial } from "@/lib/access"
import { leerSesion } from "@/lib/auth/session"

/**
 * 404 de las páginas públicas y de acceso. Se pinta dentro del layout del grupo
 * (que ya trae la marca y la cabecera); las rutas desconocidas caen en
 * `(app)/[...ruta]` y usan `(app)/not-found.tsx`.
 */
export default async function NoEncontrada() {
  const sesion = await leerSesion()
  const destino = sesion ? rutaInicial(sesion.rolActivo, sesion.cuenta) : "/login"

  return (
    <Empty className="border bg-background">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileQuestion />
        </EmptyMedia>
        <EmptyTitle>No encontramos esta página</EmptyTitle>
        <EmptyDescription>
          La dirección no existe o ya no está disponible. Revisa el enlace o vuelve al inicio.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row flex-wrap justify-center">
        <Button render={<Link href={destino} />}>{sesion ? "Volver al inicio" : "Iniciar sesión"}</Button>
        <Button variant="outline" render={<Link href="/catalogo" />}>
          Ver convocatorias
        </Button>
      </EmptyContent>
    </Empty>
  )
}
