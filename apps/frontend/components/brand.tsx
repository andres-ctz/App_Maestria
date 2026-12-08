import { GraduationCap } from "lucide-react"
import { urlLogotipo, type ConfiguracionPublica } from "@/lib/institucion/tipos"
import { cn } from "@/lib/utils"

export type Marca = Pick<ConfiguracionPublica, "nombre" | "unidad" | "logotipo">

/**
 * Logotipo de la institución, o el icono predeterminado si no hay (§3.1). Es decorativo (alt vacío) porque el nombre siempre aparece a su lado. `className` fija el cuadro del logotipo (el menú lateral usa uno más pequeño que el login).
 */
export function MarcaLogotipo({ marca, className, alt = "" }: { marca: Marca; className: string; alt?: string }) {
  if (!marca.logotipo) {
    return (
      <div className={cn("flex items-center justify-center rounded-lg bg-primary text-primary-foreground", className)}>
        <GraduationCap className="size-5" aria-hidden />
      </div>
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- PNG ya redimensionado por el backend y servido por /descargas/institucion/logotipo
    <img src={urlLogotipo(marca.logotipo.version)} alt={alt} width={marca.logotipo.ancho} height={marca.logotipo.alto} className={cn("object-contain", className)} />
  )
}

export function Brand({ marca }: { marca: Marca }) {
  return (
    <div className="flex items-center gap-3">
      <MarcaLogotipo marca={marca} className="size-9" />
      <div className="flex flex-col leading-tight">
        <span className="font-semibold">{marca.nombre}</span>
        {marca.unidad && <span className="text-xs text-muted-foreground">{marca.unidad}</span>}
      </div>
    </div>
  )
}
