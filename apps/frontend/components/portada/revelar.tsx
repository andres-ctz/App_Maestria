"use client"

import { useEffect, useRef } from "react"
import { cn } from "@/lib/utils"

/**
 * Revela su contenido al entrar en pantalla (IntersectionObserver; transform y opacity).
 * El contenido es visible por defecto: solo se oculta, después de hidratar, si queda fuera de la ventana, y nunca con
 * `prefers-reduced-motion`. Si el script falla, no se pierde nada.
 */
export function Revelar({ children, className, retraso = 0 }: { children: React.ReactNode; className?: string; retraso?: number }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    if (el.getBoundingClientRect().top < window.innerHeight * 0.92) return
    el.setAttribute("data-revelar", "oculto")
    const observador = new IntersectionObserver(
      ([entrada]) => {
        if (!entrada.isIntersecting) return
        el.setAttribute("data-revelar", "visto")
        observador.disconnect()
      },
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
    )
    observador.observe(el)
    return () => observador.disconnect()
  }, [])

  return (
    <div ref={ref} className={cn(className)} style={retraso ? ({ "--retraso": `${retraso}ms` } as React.CSSProperties) : undefined}>
      {children}
    </div>
  )
}
