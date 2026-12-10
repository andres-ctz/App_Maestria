"use client"

import { Children, useCallback, useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react"
import { Button } from "@/components/ui/button"
import { accionDeTecla, indiceDestino, indiceMasCercano, limitesDeDesplazamiento } from "@/lib/portada/carrusel"
import { cn } from "@/lib/utils"

const sinMovimiento = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * Carrusel horizontal con ajuste al deslizar (scroll-snap). Se maneja con los botones, con las flechas, Inicio y Fin del
 * teclado (la pista recibe el foco) y con el dedo o la rueda. Con `autoavance` (ms) rota solo, pero muestra un botón de pausa,
 * se detiene al pasar el puntero o enfocar dentro, al salir de la pantalla y con `prefers-reduced-motion`.
 */
export function Carrusel({
  etiqueta,
  children,
  claseDiapositiva,
  autoavance,
  className,
}: {
  etiqueta: string
  children: React.ReactNode
  /** Ancho de cada diapositiva (clases de Tailwind). */
  claseDiapositiva: string
  autoavance?: number
  className?: string
}) {
  const pista = useRef<HTMLUListElement>(null)
  const diapositivas = Children.toArray(children)
  const total = diapositivas.length
  const [actual, setActual] = useState(0)
  const [limites, setLimites] = useState({ anterior: false, siguiente: total > 1 })
  const [pausado, setPausado] = useState(false)
  const [suspendido, setSuspendido] = useState(false)
  const [enPantalla, setEnPantalla] = useState(true)
  const [reducido, setReducido] = useState(false)
  const rotando = Boolean(autoavance) && !reducido

  useEffect(() => {
    // Preferencia del sistema: se lee después de hidratar para no desajustar el HTML del servidor.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lectura única de una preferencia del navegador
    setReducido(sinMovimiento())
  }, [])

  const inicios = useCallback(() => {
    const el = pista.current
    if (!el) return []
    // El relleno lateral de la pista es también su margen de ajuste: la primera diapositiva queda en desplazamiento 0.
    const base = el.getBoundingClientRect().left - el.scrollLeft + parseFloat(getComputedStyle(el).paddingLeft)
    return Array.from(el.children).map((hijo) => hijo.getBoundingClientRect().left - base)
  }, [])

  const medir = useCallback(() => {
    const el = pista.current
    if (!el) return
    setActual(indiceMasCercano(el.scrollLeft, inicios()))
    setLimites(limitesDeDesplazamiento(el.scrollLeft, el.clientWidth, el.scrollWidth))
  }, [inicios])

  useEffect(() => {
    const el = pista.current
    if (!el) return
    let cuadro = 0
    const alDesplazar = () => {
      cancelAnimationFrame(cuadro)
      cuadro = requestAnimationFrame(medir)
    }
    medir()
    el.addEventListener("scroll", alDesplazar, { passive: true })
    const redimension = new ResizeObserver(alDesplazar)
    redimension.observe(el)
    return () => {
      cancelAnimationFrame(cuadro)
      el.removeEventListener("scroll", alDesplazar)
      redimension.disconnect()
    }
  }, [medir, total])

  const irA = useCallback(
    (indice: number) => {
      const el = pista.current
      const destino = inicios()[indice]
      if (!el || destino === undefined) return
      el.scrollTo({ left: destino, behavior: sinMovimiento() ? "auto" : "smooth" })
    },
    [inicios],
  )

  const mover = useCallback(
    (delta: -1 | 1, circular = false) => {
      const el = pista.current
      if (!el) return
      irA(indiceDestino(indiceMasCercano(el.scrollLeft, inicios()), total, delta, circular))
    },
    [irA, inicios, total],
  )

  useEffect(() => {
    const el = pista.current
    if (!el || !autoavance) return
    const observador = new IntersectionObserver(([e]) => setEnPantalla(e.isIntersecting), { threshold: 0.3 })
    observador.observe(el)
    return () => observador.disconnect()
  }, [autoavance])

  const girando = rotando && !pausado && !suspendido && enPantalla
  useEffect(() => {
    if (!girando || !autoavance) return
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") mover(1, true)
    }, autoavance)
    return () => window.clearInterval(id)
  }, [girando, autoavance, mover])

  function alTeclear(e: React.KeyboardEvent<HTMLUListElement>) {
    if (e.target !== e.currentTarget) return
    const accion = accionDeTecla(e.key)
    if (!accion) return
    e.preventDefault()
    if (accion.tipo === "mover") mover(accion.delta)
    else irA(accion.tipo === "inicio" ? 0 : total - 1)
  }

  return (
    <section
      aria-roledescription="carrusel"
      aria-label={etiqueta}
      className={cn("flex flex-col gap-4", className)}
      onPointerEnter={() => setSuspendido(true)}
      onPointerLeave={() => setSuspendido(false)}
      onFocus={() => setSuspendido(true)}
      onBlur={() => setSuspendido(false)}
    >
      <ul
        ref={pista}
        tabIndex={0}
        aria-label={`${etiqueta}: use las flechas para recorrer las diapositivas`}
        aria-live={girando ? "off" : "polite"}
        onKeyDown={alTeclear}
        className="sin-barra -mx-4 -my-6 flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain px-4 py-6 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:-mx-8 md:px-8 md:scroll-px-8 scroll-px-4 rounded-capa"
      >
        {diapositivas.map((hijo, i) => (
          <li
            key={i}
            role="group"
            aria-roledescription="diapositiva"
            aria-label={`${i + 1} de ${total}`}
            className={cn("flex min-w-0 shrink-0 snap-start", claseDiapositiva)}
          >
            {hijo}
          </li>
        ))}
      </ul>
      {total > 1 && (rotando || limites.anterior || limites.siguiente) && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground cifras" aria-hidden="true">
            {actual + 1} de {total}
          </p>
          <div className="flex items-center gap-2">
            {rotando && (
              <Button variant="outline" size="icon" className="size-10" aria-pressed={pausado} aria-label={pausado ? "Reanudar la rotación automática" : "Pausar la rotación automática"} onClick={() => setPausado((p) => !p)}>
                {pausado ? <Play /> : <Pause />}
              </Button>
            )}
            <Button variant="outline" size="icon" className="size-10" aria-label="Diapositiva anterior" disabled={!rotando && !limites.anterior} onClick={() => mover(-1, rotando)}>
              <ChevronLeft />
            </Button>
            <Button variant="outline" size="icon" className="size-10" aria-label="Diapositiva siguiente" disabled={!rotando && !limites.siguiente} onClick={() => mover(1, rotando)}>
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
