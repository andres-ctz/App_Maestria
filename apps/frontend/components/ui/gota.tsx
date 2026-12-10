'use client'

import * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * La gota (D-437): vidrio líquido que se estira hacia el elemento elegido.
 * Los estilos viven en `app/globals.css` (`.gota`, `.contenedor-gota`).
 * Las variables --g-l/--g-r/--g-t/--g-b son los márgenes a cada borde del contenedor.
 */

export type EjeGota = 'horizontal' | 'vertical'
export type DireccionGota = 'fwd' | 'back' | 'none'

/** Márgenes de la gota respecto de cada borde de su contenedor, en px. */
export interface MedidaGota {
  l: number
  r: number
  t: number
  b: number
}

interface Caja {
  left: number
  top: number
  width: number
  height: number
}

/** Selector predeterminado del elemento activo: barra lateral, Toggle de base-ui, pestañas y enlaces. */
export const SELECTOR_ACTIVO_GOTA =
  '[data-active="true"], [data-active=""], [data-pressed], [aria-pressed="true"], [aria-current="page"], [data-state="on"]'

/** Mapea las variables de Tabs.Indicator (base-ui) a las de la gota. */
export const GOTA_VARIABLES_TABS = {
  '--g-l': 'var(--active-tab-left)',
  '--g-r': 'var(--active-tab-right)',
  '--g-t': 'var(--active-tab-top)',
  '--g-b': 'var(--active-tab-bottom)',
} as React.CSSProperties

/** Clase de la gota, para pasarla a `Tabs.Indicator`. */
export const CLASE_GOTA = 'gota'

/** Medida del elemento dentro del contenedor, a partir de sus cajas (getBoundingClientRect). */
export function calcularMedida(contenedor: Caja, elemento: Caja, borde = { left: 0, top: 0 }): MedidaGota {
  const l = elemento.left - contenedor.left - borde.left
  const t = elemento.top - contenedor.top - borde.top
  return {
    l,
    t,
    r: contenedor.width - borde.left * 2 - (l + elemento.width),
    b: contenedor.height - borde.top * 2 - (t + elemento.height),
  }
}

/**
 * Dirección del movimiento: 'fwd' (derecha o abajo), 'back' (izquierda o arriba)
 * o 'none' (primera medida, mismo lugar o movimiento reducido: la gota salta sin estirarse).
 */
export function calcularDireccion(
  anterior: MedidaGota | null,
  siguiente: MedidaGota,
  eje: EjeGota = 'horizontal',
  movimientoReducido = false,
): DireccionGota {
  if (movimientoReducido || !anterior) return 'none'
  const antes = eje === 'horizontal' ? anterior.l - anterior.r : anterior.t - anterior.b
  const despues = eje === 'horizontal' ? siguiente.l - siguiente.r : siguiente.t - siguiente.b
  if (despues === antes) return 'none'
  return despues > antes ? 'fwd' : 'back'
}

export function prefiereMovimientoReducido(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

const ATRIBUTOS_ACTIVO = ['data-active', 'aria-pressed', 'data-pressed', 'data-state', 'aria-current']

interface OpcionesGota {
  /** Selector CSS del elemento activo dentro del contenedor. */
  selector?: string
  eje?: EjeGota
}

/**
 * Mide el elemento activo del contenedor y escribe --g-l/--g-r/--g-t/--g-b y data-dir en él.
 * La primera medida no se anima (`data-listo` se marca después).
 */
export function useGota<T extends HTMLElement = HTMLDivElement>({
  selector = SELECTOR_ACTIVO_GOTA,
  eje = 'horizontal',
}: OpcionesGota = {}) {
  const ref = React.useRef<T | null>(null)

  React.useLayoutEffect(() => {
    const contenedor = ref.current
    if (!contenedor) return
    let anterior: MedidaGota | null = null
    let cuadro = 0

    const medir = () => {
      const activo = contenedor.querySelector<HTMLElement>(selector)
      if (!activo) {
        contenedor.setAttribute('data-sin-activo', '')
        return
      }
      contenedor.removeAttribute('data-sin-activo')
      const c = contenedor.getBoundingClientRect()
      const a = activo.getBoundingClientRect()
      const medida = calcularMedida(c, a, { left: contenedor.clientLeft, top: contenedor.clientTop })
      if (anterior && anterior.l === medida.l && anterior.r === medida.r && anterior.t === medida.t && anterior.b === medida.b) return
      contenedor.setAttribute('data-dir', calcularDireccion(anterior, medida, eje, prefiereMovimientoReducido()))
      contenedor.style.setProperty('--g-l', `${medida.l}px`)
      contenedor.style.setProperty('--g-r', `${medida.r}px`)
      contenedor.style.setProperty('--g-t', `${medida.t}px`)
      contenedor.style.setProperty('--g-b', `${medida.b}px`)
      if (!anterior) cuadro = requestAnimationFrame(() => contenedor.setAttribute('data-listo', ''))
      anterior = medida
    }

    medir()
    const redimension = new ResizeObserver(medir)
    redimension.observe(contenedor)
    const mutaciones = new MutationObserver(medir)
    mutaciones.observe(contenedor, { subtree: true, childList: true, attributes: true, attributeFilter: ATRIBUTOS_ACTIVO })
    return () => {
      cancelAnimationFrame(cuadro)
      redimension.disconnect()
      mutaciones.disconnect()
    }
  }, [selector, eje])

  return ref
}

/** La gota en sí: decorativa, se coloca como primer hijo de un `ContenedorGota`. */
function Gota({ className, ...props }: React.ComponentProps<'span'>) {
  return <span aria-hidden="true" data-slot="gota" className={cn(CLASE_GOTA, className)} {...props} />
}

interface ContenedorGotaProps extends React.ComponentProps<'div'>, OpcionesGota {}

/** Contenedor que posiciona su `Gota` sobre el elemento que coincide con `selector`. */
function ContenedorGota({ selector, eje = 'horizontal', className, children, ...props }: ContenedorGotaProps) {
  const ref = useGota<HTMLDivElement>({ selector, eje })
  return (
    <div ref={ref} data-slot="contenedor-gota" data-eje={eje} className={cn('contenedor-gota', className)} {...props}>
      <Gota />
      {children}
    </div>
  )
}

export { Gota, ContenedorGota }
