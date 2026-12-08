import { afterEach, describe, expect, it, vi } from "vitest"

let cabecera: string | null = null
let agente: string | null = null
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => (n === "x-forwarded-for" ? cabecera : n === "user-agent" ? agente : null) }),
  cookies: async () => ({ get: () => undefined }),
}))

import { agenteUsuarioVisitante, cabecerasContextoVisitante, ipVisitante } from "@/lib/api/servidor"

afterEach(() => {
  vi.unstubAllEnvs()
  cabecera = null
  agente = null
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

describe("cabecerasContextoVisitante", () => {
  it("sin proxies de confianza reenvía solo el agente de usuario", async () => {
    cabecera = "203.0.113.5"
    agente = "Navegador/1.0"
    expect(await cabecerasContextoVisitante()).toEqual({ "user-agent": "Navegador/1.0" })
  })
  it("con un proxy reenvía la IP validada y el agente", async () => {
    vi.stubEnv("PROXIES_DELANTE_DE_NEXT", "1")
    cabecera = "1.2.3.4, 203.0.113.5"
    agente = "Navegador/1.0"
    expect(await cabecerasContextoVisitante()).toEqual({ "x-forwarded-for": "203.0.113.5", "user-agent": "Navegador/1.0" })
  })
  it("recorta el agente a 512 caracteres", async () => {
    agente = "a".repeat(700)
    expect((await agenteUsuarioVisitante())?.length).toBe(512)
  })
  it("sin agente ni IP no añade cabeceras", async () => {
    expect(await cabecerasContextoVisitante()).toEqual({})
  })
})
