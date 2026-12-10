import type { Metadata } from "next"
import { connection } from "next/server"
import { notFound } from "next/navigation"
import { ModulePlaceholder } from "@/components/module-placeholder"
import { CatalogoPublico } from "@/components/convocatorias/catalogo-publico"
import { modoAuth } from "@/lib/auth/constants"
import { leerSesion } from "@/lib/auth/session"
import { listarCatalogo } from "@/lib/convocatorias/api"
import { ErrorCarga } from "@/lib/institucional/pagina"
import { ZONA_HORARIA } from "@/lib/config/region"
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
  const [r, sesion] = await Promise.all([listarCatalogo(), leerSesion()])
  // Los documentos públicos (D-314) vienen en la lista: una sola llamada, sin una por convocatoria.
  const documentos = r.ok ? Object.fromEntries(r.datos.convocatorias.map((c) => [c.id, c.documentos ?? []] as const)) : {}
  const visitante = !sesion ? "anonimo" : sesion.rolActivo === "postulante" ? "postulante" : "otro"
  // Fecha de hoy en Ecuador: el tablero cuenta los días hasta el cierre con ella.
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_HORARIA }).format(new Date())
  const abiertas = r.ok ? r.datos.convocatorias.filter((c) => c.estado === "abierta").length : 0
  return (
    <>
      <div className="flex flex-col gap-3 pt-2 md:pt-6">
        <h1 className="font-display text-3xl leading-tight font-semibold tracking-tight text-balance md:text-5xl">Cursos preparatorios abiertos a postulación</h1>
        <p className="max-w-2xl text-lg text-muted-foreground text-pretty">
          {r.ok && abiertas > 0
            ? `${abiertas} ${abiertas === 1 ? "convocatoria abierta" : "convocatorias abiertas"} ahora: fechas, cupos y documentos que se piden.`
            : "Cursos preparatorios para las maestrías: fechas, cupos y documentos que se piden."}
        </p>
      </div>
      {r.ok ? <CatalogoPublico convocatorias={r.datos.convocatorias} facultades={r.datos.facultades} visitante={visitante} documentos={documentos} hoy={hoy} /> : <ErrorCarga mensaje={r.mensaje} />}
    </>
  )
}
