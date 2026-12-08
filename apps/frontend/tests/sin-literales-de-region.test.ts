import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const RAIZ = join(__dirname, "..")
const PERMITIDOS = new Set(["lib/config/region.ts", "lib/mock-data.ts"])
const PROHIBIDOS = ["America/Guayaquil", "es-EC"]

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre)
    if (statSync(ruta).isDirectory()) return archivos(ruta)
    return /\.(ts|tsx)$/.test(nombre) ? [ruta] : []
  })
}

describe("región configurable", () => {
  it("la zona y el locale solo aparecen en lib/config/region.ts y lib/mock-data.ts", () => {
    const infractores: string[] = []
    for (const carpeta of ["app", "components", "lib"]) {
      for (const ruta of archivos(join(RAIZ, carpeta))) {
        const rel = relative(RAIZ, ruta).split("\\").join("/")
        if (PERMITIDOS.has(rel)) continue
        const texto = readFileSync(ruta, "utf8")
        for (const literal of PROHIBIDOS) if (texto.includes(literal)) infractores.push(`${rel}: ${literal}`)
      }
    }
    expect(infractores).toEqual([])
  })

  it("lib/format.ts no importa los datos de ejemplo", () => {
    expect(readFileSync(join(RAIZ, "lib/format.ts"), "utf8")).not.toContain("mock-data")
  })
})
