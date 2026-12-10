"use client"

import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, Clock, FileCheck2 } from "lucide-react"
import { BocetoPaso } from "@/components/portada/bocetos"
import { Button } from "@/components/ui/button"
import { ContenedorGota } from "@/components/ui/gota"
import type { PasoRecorrido } from "@/lib/portada/contenido"
import { deltaDeTeclaPaso, limitarPaso, moverPaso, pasoPorProgreso, progresoDePista, progresoParaPaso } from "@/lib/portada/recorrido"

const MEDIA_FIJO = "(min-width: 1024px) and (min-height: 760px)"

/**
 * «Cómo postular»: línea de pasos recorrida por la gota. Se avanza con clic, con los botones o las flechas, y, en pantallas
 * grandes, también al desplazar la página (el bloque queda fijo mientras se recorre la pista).
 */
export function Recorrido({ pasos }: { pasos: PasoRecorrido[] }) {
  const total = pasos.length
  const [activo, setActivo] = useState(0)
  const pista = useRef<HTMLDivElement>(null)
  const fijo = useRef<HTMLDivElement>(null)
  const riel = useRef<HTMLOListElement>(null)
  const bloqueadoHasta = useRef(0)

  // Desplazamiento → paso (solo cuando la sección queda fija).
  useEffect(() => {
    const consulta = window.matchMedia(MEDIA_FIJO)
    const tope = () => parseFloat(getComputedStyle(fijo.current!).top) || 96
    let cuadro = 0
    const medir = () => {
      if (!consulta.matches || !pista.current || !fijo.current || performance.now() < bloqueadoHasta.current) return
      const caja = pista.current.getBoundingClientRect()
      const progreso = progresoDePista(caja.top, caja.height, fijo.current.offsetHeight, tope())
      setActivo(pasoPorProgreso(progreso, total))
    }
    const alDesplazar = () => {
      cancelAnimationFrame(cuadro)
      cuadro = requestAnimationFrame(medir)
    }
    window.addEventListener("scroll", alDesplazar, { passive: true })
    window.addEventListener("resize", alDesplazar)
    return () => {
      cancelAnimationFrame(cuadro)
      window.removeEventListener("scroll", alDesplazar)
      window.removeEventListener("resize", alDesplazar)
    }
  }, [total])

  // Paso → desplazamiento: al elegir un paso se lleva la página a su tramo, para que el scroll y la gota no se contradigan.
  const irA = useCallback(
    (indice: number) => {
      const nuevo = limitarPaso(indice, total)
      setActivo(nuevo)
      if (!window.matchMedia(MEDIA_FIJO).matches || !pista.current || !fijo.current) return
      const caja = pista.current.getBoundingClientRect()
      const recorrido = caja.height - fijo.current.offsetHeight
      const destino = window.scrollY + caja.top - (parseFloat(getComputedStyle(fijo.current).top) || 96) + progresoParaPaso(nuevo, total) * recorrido
      bloqueadoHasta.current = performance.now() + 900
      window.scrollTo({ top: destino, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
    },
    [total],
  )

  function alTeclear(e: React.KeyboardEvent<HTMLOListElement>) {
    const delta = deltaDeTeclaPaso(e.key)
    if (!delta) return
    e.preventDefault()
    const nuevo = moverPaso(activo, total, delta)
    irA(nuevo)
    riel.current?.querySelectorAll<HTMLButtonElement>("button")[nuevo]?.focus({ preventScroll: true })
  }

  const paso = pasos[activo]
  const ultimo = activo === total - 1

  return (
    <div ref={pista} className="recorrido-pista">
      <div ref={fijo} className="recorrido-fijo flex flex-col gap-5">
        <div>
          <ContenedorGota className="esmerilado flex w-full rounded-capsula p-1.5">
            <ol ref={riel} onKeyDown={alTeclear} aria-label="Pasos de la postulación" className="flex w-full min-w-0 gap-1">
              {pasos.map((p, i) => (
                <li key={p.id} className="flex min-w-0 flex-1">
                  <button
                    type="button"
                    data-active={i === activo}
                    aria-current={i === activo ? "step" : undefined}
                    aria-label={`Paso ${i + 1}: ${p.corto}`}
                    onClick={() => irA(i)}
                    className="flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-capsula px-1 text-sm font-medium text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[active=true]:text-(--gota-texto) lg:px-3"
                  >
                    <span className="font-display text-sm cifras" aria-hidden="true">{i + 1}</span>
                    <span className="hidden truncate lg:inline" aria-hidden="true">{p.corto}</span>
                  </button>
                </li>
              ))}
            </ol>
          </ContenedorGota>
          <div className="mx-4 mt-3 h-1 overflow-hidden rounded-full bg-foreground/10" aria-hidden="true">
            <div className="h-full origin-left rounded-full bg-primary transition-transform duration-300 ease-out sin-movimiento:transition-none" style={{ transform: `scaleX(${(activo + 1) / total})` }} />
          </div>
        </div>

        <div className="vidrio grid gap-6 rounded-capa p-5 md:p-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-10">
          <div key={paso.id} className="portada-entra flex min-w-0 flex-col gap-5">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-muted-foreground cifras">
                Paso {activo + 1} de {total}
              </p>
              <h3 className="text-2xl leading-tight font-semibold text-balance md:text-3xl">{paso.titulo}</h3>
              <p className="max-w-prose text-base text-pretty text-foreground/85">{paso.haces}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <FileCheck2 className="size-4 text-primary" aria-hidden="true" />
                  Qué necesitas
                </p>
                <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
                  {paso.necesitas.map((n) => (
                    <li key={n} className="flex gap-2">
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                      {n}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-col gap-2">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Clock className="size-4 text-primary" aria-hidden="true" />
                  Cuánto tarda
                </p>
                <p className="text-sm text-muted-foreground">{paso.tarda}</p>
                {paso.enlace && (
                  <Link href={paso.enlace.href} className="w-fit rounded-md text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
                    {paso.enlace.texto}
                  </Link>
                )}
              </div>
            </div>
          </div>
          <div key={`${paso.id}-boceto`} className="portada-entra min-w-0">
            <BocetoPaso indice={activo} />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="lg" className="h-11 px-4" onClick={() => irA(activo - 1)} disabled={activo === 0}>
              <ArrowLeft data-icon="inline-start" />
              Anterior
            </Button>
            {!ultimo && (
              <Button variant="outline" size="lg" className="h-11 px-4" onClick={() => irA(activo + 1)}>
                Siguiente
                <ArrowRight data-icon="inline-end" />
              </Button>
            )}
          </div>
          {(activo === 0 || ultimo) && (
            <Button size="lg" className="h-11 px-5" render={<Link href="/registro" />}>
              Crear mi cuenta
              <ArrowRight data-icon="inline-end" />
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
