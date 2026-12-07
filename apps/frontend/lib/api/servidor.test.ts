import { afterEach, describe, expect, it, vi } from "vitest"

let cabecera: string | null = null
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => (n === "x-forwarded-for" ? cabecera : null) }),
  cookies: async () => ({ get: () => undefined }),
}))

import { ipVisitante } from "@/lib/api/servidor"

afterEach(() => {
  vi.unstubAllEnvs()
  cabecera = null
})

describe("ipVisitante", () => {
  it("con 0 (por defecto) no reenvía nada", async () => {
    cabecera = "203.0.113.5"
    expect(await ipVisitante()).toBeUndefined()
    vi.stubEnv("PROXIES_DELANTE_DE_NEXT", "0")
    expect(await ipVisitante()).toBeUndefined()
  })
  it("con 1 y una cadena falsa a la izquierda toma la última", async () => {
    vi.stubEnv("PROXIES_DELANTE_DE_NEXT", "1")
    cabecera = "1.2.3.4, 203.0.113.5"
    expect(await ipVisitante()).toBe("203.0.113.5")
  })
  it("un valor que no es IP no se reenvía", async () => {
    vi.stubEnv("PROXIES_DELANTE_DE_NEXT", "1")
    cabecera = "1.2.3.4, no-es-ip"
    expect(await ipVisitante()).toBeUndefined()
  })
  it("N mayor que la longitud no reenvía nada", async () => {
    vi.stubEnv("PROXIES_DELANTE_DE_NEXT", "3")
    cabecera = "203.0.113.5"
    expect(await ipVisitante()).toBeUndefined()
  })
})
