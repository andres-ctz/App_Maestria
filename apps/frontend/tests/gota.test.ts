import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { calcularDireccion, calcularMedida, Gota, GOTA_VARIABLES_TABS, type MedidaGota } from "@/components/ui/gota"

const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8")
const m = (l: number, r: number, t = 0, b = 0): MedidaGota => ({ l, r, t, b })

describe("la gota", () => {
  it("es decorativa: aria-hidden y clase gota", () => {
    const html = renderToStaticMarkup(createElement(Gota))
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('class="gota"')
  })

  it("calcula la medida respecto del contenedor, descontando el borde", () => {
    const contenedor = { left: 100, top: 50, width: 300, height: 40 }
    const elemento = { left: 110, top: 52, width: 80, height: 36 }
    expect(calcularMedida(contenedor, elemento)).toEqual({ l: 10, t: 2, r: 210, b: 2 })
    expect(calcularMedida(contenedor, elemento, { left: 1, top: 1 })).toEqual({ l: 9, t: 1, r: 209, b: 1 })
  })

  it("calcula la dirección en horizontal y en vertical", () => {
    expect(calcularDireccion(m(0, 200), m(100, 100))).toBe("fwd")
    expect(calcularDireccion(m(100, 100), m(0, 200))).toBe("back")
    expect(calcularDireccion(m(0, 0, 0, 100), m(0, 0, 60, 40), "vertical")).toBe("fwd")
    expect(calcularDireccion(m(0, 0, 60, 40), m(0, 0, 0, 100), "vertical")).toBe("back")
  })

  it("la primera medida y un cambio de tamaño en el mismo lugar no se animan", () => {
    expect(calcularDireccion(null, m(10, 10))).toBe("none")
    expect(calcularDireccion(m(10, 10), m(10, 10))).toBe("none")
  })

  it("con movimiento reducido salta sin estirarse (dirección none, sin transición en CSS)", () => {
    expect(calcularDireccion(m(0, 200), m(100, 100), "horizontal", true)).toBe("none")
    const bloque = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)", css.indexOf(".gota")))
    expect(bloque).toMatch(/\.gota[\s\S]*transition: none !important/)
  })

  it("mapea las variables de Tabs.Indicator", () => {
    expect(GOTA_VARIABLES_TABS).toEqual({
      "--g-l": "var(--active-tab-left)",
      "--g-r": "var(--active-tab-right)",
      "--g-t": "var(--active-tab-top)",
      "--g-b": "var(--active-tab-bottom)",
    })
  })
})
