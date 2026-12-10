import type { Metadata } from "next"
import Link from "next/link"
import { FileQuestion } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { rutaInicial } from "@/lib/access"
import { requerirSesion } from "@/lib/auth/session"

export const metadata: Metadata = { title: "Página no encontrada" }

/** 404 dentro de la aplicación: conserva el menú lateral y la cabecera. */
export default async function NoEncontradaApp() {
  const { rolActivo, cuenta } = await requerirSesion()

  return (
    <Empty className="esmerilado m-auto max-w-xl flex-none border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileQuestion />
        </EmptyMedia>
        <EmptyTitle>No encontramos esta página</EmptyTitle>
        <EmptyDescription>
          La dirección no existe o el registro que buscas ya no está disponible. Revisa el enlace o vuelve al inicio.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button render={<Link href={rutaInicial(rolActivo, cuenta)} />}>Volver al inicio</Button>
      </EmptyContent>
    </Empty>
  )
}
