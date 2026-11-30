import type { Metadata } from "next"
import { connection } from "next/server"
import { notFound } from "next/navigation"
import { ModulePlaceholder } from "@/components/module-placeholder"
import { CatalogoPublico } from "@/components/convocatorias/catalogo-publico"
import { modoAuth } from "@/lib/auth/constants"
import { listarCatalogo } from "@/lib/convocatorias/api"
import { ErrorCarga } from "@/lib/institucional/pagina"
import { buscarRuta } from "@/lib/modules"

export const metadata: Metadata = { title: "Convocatorias disponibles" }

/** Catálogo público (§5.4, D-025). Se consulta sin iniciar sesión. */
export default async function CatalogoPage() {
  await connection()
  if (modoAuth() !== "backend") {
    const ruta = buscarRuta("/catalogo")
    if (!ruta) notFound()
    return <ModulePlaceholder ruta={ruta} />
  }
  const r = await listarCatalogo()
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Convocatorias disponibles</h1>
        <p className="text-muted-foreground">Cursos preparatorios para las maestrías: fechas, cupos y documentos que se piden.</p>
      </div>
      {r.ok ? <CatalogoPublico convocatorias={r.datos.convocatorias} facultades={r.datos.facultades} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
