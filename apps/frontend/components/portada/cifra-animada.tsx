"use client"

import { useEffect, useRef, useState } from "react"

/**
 * Cifra que cuenta desde cero al aparecer. El valor final se pinta desde el servidor (sin script se lee igual), y los lectores
 * de pantalla oyen siempre el valor final. Con `prefers-reduced-motion` no cuenta.
 */
export function CifraAnimada({ valor, className }: { valor: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [mostrado, setMostrado] = useState(valor)

  useEffect(() => {
    const el = ref.current
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return
    let cuadro = 0
    // Se parte de cero solo si la cifra queda fuera de la pantalla: nunca se ve un salto.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reinicio puntual antes de contar al aparecer
    setMostrado(0)
    const observador = new IntersectionObserver(
      ([entrada]) => {
        if (!entrada.isIntersecting) return
        observador.disconnect()
        const inicio = performance.now()
        const duracion = 1100
        const paso = (ahora: number) => {
          const t = Math.min((ahora - inicio) / duracion, 1)
          setMostrado(Math.round(valor * (1 - Math.pow(1 - t, 4))))
          if (t < 1) cuadro = requestAnimationFrame(paso)
        }
        cuadro = requestAnimationFrame(paso)
      },
      { threshold: 0.6 },
    )
    observador.observe(el)
    return () => {
      observador.disconnect()
      cancelAnimationFrame(cuadro)
    }
  }, [valor])

  return (
    <span ref={ref} className={className}>
      <span aria-hidden="true">{mostrado}</span>
      <span className="sr-only">{valor}</span>
    </span>
  )
}
