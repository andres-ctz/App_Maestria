/** Piezas comunes de los formularios de filtros por GET (auditoría y reportes). */
export const claseSelect =
  "h-11 w-full min-w-0 rounded-full border border-input bg-(--superficie-esmerilada) sin-transparencia:bg-(--superficie-opaca) px-3.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm "

export function Campo({ id, etiqueta, error, ayudaTexto, children }: { id: string; etiqueta: string; error?: string; ayudaTexto?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {etiqueta}
      </label>
      {children}
      {ayudaTexto && (
        <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
          {ayudaTexto}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

export const ayuda = (id: string, error?: string, conAyuda = false) => {
  const ids = [conAyuda ? `${id}-ayuda` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ")
  return { ...(error ? { "aria-invalid": true as const } : {}), ...(ids ? { "aria-describedby": ids } : {}) }
}
