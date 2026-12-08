import { afterEach, describe, expect, it, vi } from "vitest"

async function cargar() {
  vi.resetModules()
  return import("@/lib/config/region")
}

describe("región (zona horaria, locale y etiqueta)", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("sin variables usa Ecuador", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZONA_HORARIA", "")
    vi.stubEnv("NEXT_PUBLIC_LOCALE", "")
    vi.stubEnv("NEXT_PUBLIC_ETIQUETA_ZONA_HORARIA", "")
    const r = await cargar()
    expect(r.ZONA_HORARIA).toBe("America/Guayaquil")
    expect(r.LOCALE).toBe("es-EC")
    expect(r.ETIQUETA_ZONA).toBe("hora de Ecuador")
  })

  it("con variables toma sus valores", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZONA_HORARIA", "America/Bogota")
    vi.stubEnv("NEXT_PUBLIC_LOCALE", "es-CO")
    vi.stubEnv("NEXT_PUBLIC_ETIQUETA_ZONA_HORARIA", "hora de Colombia")
    const r = await cargar()
    expect(r.ZONA_HORARIA).toBe("America/Bogota")
    expect(r.LOCALE).toBe("es-CO")
    expect(r.ETIQUETA_ZONA).toBe("hora de Colombia")
  })

  it("institucion.ts reexporta la zona de region.ts", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZONA_HORARIA", "America/Bogota")
    vi.resetModules()
    const { ZONA_HORARIA } = await import("@/lib/config/institucion")
    expect(ZONA_HORARIA).toBe("America/Bogota")
  })
})
