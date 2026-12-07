import { FileX } from "lucide-react"
import { ZONA_HORARIA } from "@/lib/config/region"
import { textoArchivoEliminado } from "@/lib/retencion/tipos"
import { cn } from "@/lib/utils"

/** Archivo cuyo contenido borró la política de retención (D-404): sin enlace de descarga. */
export function ArchivoEliminado({ eliminadoEn, className }: { eliminadoEn: string; className?: string }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2 text-sm text-muted-foreground", className)}>
      <FileX className="size-4 shrink-0" aria-hidden />
      <span>{textoArchivoEliminado(eliminadoEn, ZONA_HORARIA)}</span>
    </span>
  )
}
