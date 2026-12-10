"use client"

import { useEffect, useRef } from "react"
import { inclinacionDe } from "@/lib/auth/login-ui"

/**
 * Envoltorio de las tarjetas del acceso: entran una vez (sube y aparece), se inclinan unos grados hacia el puntero,
 * el brillo especular de cada tarjeta lo sigue y detrás respira un halo de cáustica con órbitas finas. Solo con ratón
 * o lápiz y sin `prefers-reduced-motion`; en táctil no hay inclinación. Los hijos mantienen su contenido y foco.
 */
export function TarjetaViva({ children }: { children: React.ReactNode }) {
  const marco = useRef<HTMLDivElement>(null)
  const inclinada = useRef<HTMLDivElement>(null)
  const cuadro = useRef(0)

  useEffect(() => () => cancelAnimationFrame(cuadro.current), [])

  const reposo = () => {
    cancelAnimationFrame(cuadro.current)
    const el = inclinada.current
    if (!el) return
    el.removeAttribute("data-activa")
    el.style.removeProperty("--rx")
    el.style.removeProperty("--ry")
    el.querySelectorAll<HTMLElement>("[data-slot=card]").forEach((c) => c.style.setProperty("--brillo", "0"))
  }

  const alMover = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const { clientX, clientY } = e
    cancelAnimationFrame(cuadro.current)
    cuadro.current = requestAnimationFrame(() => {
      const fijo = marco.current
      const el = inclinada.current
      if (!fijo || !el) return
      // La medida se toma del marco sin inclinar, para que la inclinación no cambie el cálculo.
      const { rx, ry } = inclinacionDe(clientX, clientY, fijo.getBoundingClientRect(), 3.5)
      el.setAttribute("data-activa", "")
      el.style.setProperty("--rx", `${rx}deg`)
      el.style.setProperty("--ry", `${ry}deg`)
      el.querySelectorAll<HTMLElement>("[data-slot=card]").forEach((c) => {
        const r = c.getBoundingClientRect()
        c.style.setProperty("--mx", `${Math.round(clientX - r.left)}px`)
        c.style.setProperty("--my", `${Math.round(clientY - r.top)}px`)
        c.style.setProperty("--brillo", "1")
      })
    })
  }

  return (
    <div ref={marco} className="acceso-entra relative isolate w-full" onPointerMove={alMover} onPointerLeave={reposo}>
      <div aria-hidden className="pointer-events-none absolute -inset-10 -z-10 hidden sm:block">
        <div
          className="acceso-halo absolute inset-0 rounded-full"
          style={{
            background:
              "radial-gradient(closest-side at 38% 40%, var(--caustica-2), transparent 72%), radial-gradient(closest-side at 66% 64%, var(--caustica-1), transparent 72%)",
          }}
        />
        <div className="acceso-orbita absolute top-1/2 left-1/2 -mt-[18.5rem] -ml-[18.5rem] hidden size-[37rem] rounded-full border border-foreground/[0.07] lg:block">
          <span className="absolute top-1/2 -left-1 size-2 rounded-full bg-primary shadow-[0_0_14px_3px_oklch(from_var(--primary)_l_c_h/0.55)]" />
        </div>
        <div className="acceso-orbita acceso-orbita-inversa absolute top-1/2 left-1/2 -mt-[22.5rem] -ml-[22.5rem] hidden size-[45rem] rounded-full border border-foreground/[0.05] lg:block">
          <span className="absolute -top-1 left-1/3 size-1.5 rounded-full bg-(--agua) shadow-[0_0_12px_3px_oklch(from_var(--agua)_l_c_h/0.5)]" />
        </div>
      </div>
      <div ref={inclinada} className="acceso-inclina acceso-brilla flex w-full flex-col gap-4">
        {children}
      </div>
    </div>
  )
}
