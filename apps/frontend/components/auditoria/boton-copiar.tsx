"use client"

import * as React from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"

/** Copia un texto al portapapeles y lo anuncia (aria-live) sin depender del color. */
export function BotonCopiar({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const [estado, setEstado] = React.useState<"" | "copiado" | "error">("")
  const temporizador = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  React.useEffect(() => () => clearTimeout(temporizador.current), [])
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto)
      setEstado("copiado")
    } catch {
      setEstado("error")
    }
    clearTimeout(temporizador.current)
    temporizador.current = setTimeout(() => setEstado(""), 2500)
  }
  return (
    <>
      <Button type="button" variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={copiar} aria-label={etiqueta}>
        {estado === "copiado" ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
        Copiar
      </Button>
      <span role="status" className="text-xs text-muted-foreground">
        {estado === "copiado" ? "Copiado" : estado === "error" ? "No se pudo copiar" : ""}
      </span>
    </>
  )
}
