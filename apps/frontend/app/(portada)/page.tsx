import { connection } from "next/server"
import { CierreYPie, TestimoniosYPreguntas } from "@/components/portada/cierre"
import { ConvocatoriasPortada } from "@/components/portada/convocatorias-portada"
import { FranjaCifras } from "@/components/portada/franja-cifras"
import { Hero } from "@/components/portada/hero"
import { Institucion } from "@/components/portada/institucion"
import { Recorrido } from "@/components/portada/recorrido"
import { Revelar } from "@/components/portada/revelar"
import { modoAuth } from "@/lib/auth/constants"
import { leerSesion } from "@/lib/auth/session"
import { ZONA_HORARIA } from "@/lib/config/region"
import { listarCatalogo } from "@/lib/convocatorias/api"
import type { ConvocatoriaPublica } from "@/lib/convocatorias/tipos"
import { obtenerConfiguracionPublica } from "@/lib/institucion/publica"
import { pasosRecorrido } from "@/lib/portada/contenido"
import { convocatoriasVigentes, programasDelCatalogo, resumirCatalogo } from "@/lib/portada/resumen"

/**
 * Portada pública (D-443): resumen de la institución, convocatorias reales y el recorrido de postulación.
 * Sin sesión, el proxy deja ver «/»; con sesión sigue llevando al panel del rol.
 */
export default async function PortadaPage() {
  await connection()
  const marca = await obtenerConfiguracionPublica()
  // Sin backend (modo demostración) no hay catálogo: la portada muestra sus estados vacíos.
  let catalogo: ConvocatoriaPublica[] = []
  let error: string | undefined
  let documentos: Record<string, ConvocatoriaPublica["documentos"]> = {}
  let visitante: "anonimo" | "postulante" | "otro" = "anonimo"
  if (modoAuth() === "backend") {
    const [r, sesion] = await Promise.all([listarCatalogo(), leerSesion()])
    if (r.ok) {
      catalogo = r.datos.convocatorias
      documentos = Object.fromEntries(catalogo.map((c) => [c.id, c.documentos ?? []] as const))
    } else error = r.mensaje
    visitante = !sesion ? "anonimo" : sesion.rolActivo === "postulante" ? "postulante" : "otro"
  }
  // Fecha de hoy en Ecuador: el plazo se cuenta con ella.
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_HORARIA }).format(new Date())
  const vigentes = convocatoriasVigentes(catalogo)
  const resumen = resumirCatalogo(catalogo)

  return (
    <main className="flex flex-1 flex-col">
      <Hero vigentes={vigentes} hoy={hoy} />
      {catalogo.length > 0 && <FranjaCifras resumen={resumen} />}
      <Institucion nombre={marca.nombre} programas={programasDelCatalogo(catalogo)} />
      <ConvocatoriasPortada convocatorias={vigentes} documentos={documentos} visitante={visitante} hoy={hoy} error={error} />

      <section id="como-postular" aria-labelledby="titulo-como-postular" className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-20 md:px-8 md:pt-28 md:pb-12">
        <Revelar className="flex max-w-2xl flex-col gap-3">
          <h2 id="titulo-como-postular" className="text-3xl leading-tight font-semibold tracking-tight text-balance md:text-4xl">
            Cómo postular, paso a paso
          </h2>
          <p className="text-lg text-pretty text-muted-foreground">De crear tu cuenta a tu matrícula: elige un paso para ver qué haces, qué necesitas y cuánto tarda.</p>
        </Revelar>
        <Recorrido pasos={pasosRecorrido} />
      </section>

      <TestimoniosYPreguntas />
      <CierreYPie marca={marca} />
    </main>
  )
}
