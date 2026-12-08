import { describe, expect, it } from "vitest"
import { RUTAS, titulosPorSegmento } from "@/lib/modules"
import { TITULOS_REPORTE } from "@/lib/reportes/tipos"

/** Misma regla que `AppHeader` para el título de cada segmento. */
const titulo = (segments: string[], i: number) => {
  const href = `/${segments.slice(0, i + 1).join("/")}`
  const seg = segments[i]
  return (segments[0] === "reportes" && i === 1 ? TITULOS_REPORTE[seg] : undefined) ?? RUTAS.find((r) => r.ruta === href)?.titulo ?? titulosPorSegmento[seg] ?? seg
}

describe("títulos de las migas de pan", () => {
  it("/reportes/postulaciones usa el título del reporte", () => {
    expect(titulo(["reportes", "postulaciones"], 0)).toBe("Reportes")
    expect(titulo(["reportes", "postulaciones"], 1)).toBe("Postulaciones")
  })
  it("/postulaciones usa el título de su ruta exacta", () => {
    expect(titulo(["postulaciones"], 0)).toBe(RUTAS.find((r) => r.ruta === "/postulaciones")?.titulo)
  })
})
