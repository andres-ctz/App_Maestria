"use client"

import { useRef, useState } from "react"
import { Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FORMATOS_EXPORTACION, nombreDeContentDisposition, urlExportacionReporte, type FiltrosReporte, type FormatoExportacion } from "@/lib/reportes/tipos"

const ORDEN: FormatoExportacion[] = ["xlsx", "pdf"]
const MENSAJE_GENERICO = "No se pudo generar el archivo. Intenta nuevamente."

/**
 * Botones «Exportar Excel» y «Exportar PDF» (§17.3, D-345). Piden el archivo al manejador de descargas con los filtros aplicados
 * (el backend registra la exportación) y lo guardan; si falla, el motivo se muestra junto a los botones.
 * Si el total supera el límite técnico del formato (D-349) ese botón queda inactivo pero enfocable y se explica por qué.
 */
export function ExportarReporte({ tipo, titulo, filtros, total }: { tipo: string; titulo: string; filtros: FiltrosReporte; total: number }) {
  const excedidos = ORDEN.filter((f) => total > FORMATOS_EXPORTACION[f].limite)
  const [generando, setGenerando] = useState<FormatoExportacion | null>(null)
  const [error, setError] = useState<string | null>(null)
  const botones = useRef<Partial<Record<FormatoExportacion, HTMLButtonElement | null>>>({})

  async function exportar(formato: FormatoExportacion) {
    if (generando) return
    setGenerando(formato)
    setError(null)
    let fallo: string | null = null
    try {
      const respuesta = await fetch(urlExportacionReporte(tipo, formato, filtros), { cache: "no-store" })
      if (respuesta.ok) {
        const blob = await respuesta.blob()
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = nombreDeContentDisposition(respuesta.headers.get("content-disposition")) ?? `reporte-${tipo}.${formato}`
        document.body.appendChild(a)
        a.click()
        a.remove()
        URL.revokeObjectURL(url)
      } else {
        fallo = (await respuesta.text().catch(() => "")).trim().slice(0, 300) || MENSAJE_GENERICO
      }
    } catch {
      fallo = "No se pudo conectar con el servicio. Revisa tu conexión e inténtalo de nuevo."
    }
    setGenerando(null)
    if (fallo) {
      setError(fallo)
      requestAnimationFrame(() => botones.current[formato]?.focus())
    }
  }

  return (
    <>
      {ORDEN.map((formato) => {
        const { etiqueta } = FORMATOS_EXPORTACION[formato]
        const nombre = `Exportar ${etiqueta} del reporte ${titulo}`
        const excedido = excedidos.includes(formato)
        const ocupado = generando === formato
        return (
          <Button
            key={formato}
            ref={(el: HTMLButtonElement | null) => {
              botones.current[formato] = el
            }}
            variant="outline"
            className="min-h-11"
            type="button"
            disabled={excedido || generando !== null}
            focusableWhenDisabled
            aria-label={nombre}
            aria-describedby={excedido ? "exportar-limite" : undefined}
            aria-busy={ocupado || undefined}
            onClick={() => void exportar(formato)}
          >
            <Download data-icon="inline-start" />
            {ocupado ? "Generando…" : `Exportar ${etiqueta}`}
          </Button>
        )
      })}
      {error && (
        <p role="alert" className="basis-full text-sm text-destructive">
          {error}
        </p>
      )}
      {excedidos.length > 0 && (
        <p id="exportar-limite" className="basis-full text-sm text-muted-foreground">
          Este reporte tiene {total} filas. {excedidos.map((f) => `${FORMATOS_EXPORTACION[f].etiqueta} admite hasta ${FORMATOS_EXPORTACION[f].limite}`).join(" y ")}: acota los filtros para exportar en {excedidos.length === 1 ? "ese formato" : "estos formatos"}.
        </p>
      )}
    </>
  )
}
