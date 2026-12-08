import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth/constants", () => ({ urlBackend: () => "http://backend.example" }))

import { GET } from "@/app/descargas/institucion/logotipo/route"

const png = () => new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { "content-type": "image/png" } })
const pedir = (v: string | null, init?: RequestInit) => GET(new Request(`http://localhost/descargas/institucion/logotipo${v === null ? "" : `?v=${v}`}`, init))

describe("ruta del logotipo institucional", () => {
  const fetchMock = vi.fn()
  beforeEach(() => vi.stubGlobal("fetch", fetchMock))
  afterEach(() => {
    fetchMock.mockReset()
    vi.unstubAllGlobals()
  })

  it.each([null, "0", "abc", "-1", "1.5", "1234567890"])("rechaza una versión inválida (%s) sin consultar al backend", async (v) => {
    const r = await pedir(v)
    expect([400, 404]).toContain(r.status)
    expect(r.headers.get("cache-control")).toBe("no-store")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("entrega el PNG vigente con caché inmutable", async () => {
    fetchMock.mockResolvedValue(png())
    const r = await pedir("3")
    expect(r.status).toBe(200)
    expect(r.headers.get("content-type")).toBe("image/png")
    expect(r.headers.get("cache-control")).toContain("immutable")
    expect(fetchMock.mock.calls[0][0]).toBe("http://backend.example/institucion/logotipo?v=3")
  })

  it("responde 502 si el backend no devuelve image/png", async () => {
    fetchMock.mockResolvedValue(new Response("<svg/>", { status: 200, headers: { "content-type": "image/svg+xml" } }))
    const r = await pedir("3")
    expect(r.status).toBe(502)
    expect(r.headers.get("cache-control")).toBe("no-store")
  })

  it("un 404 del backend no es inmutable", async () => {
    fetchMock.mockResolvedValue(new Response("no", { status: 404 }))
    const r = await pedir("3")
    expect(r.status).toBe(404)
    expect(r.headers.get("cache-control")).not.toContain("immutable")
  })

  it("no reenvía cookies ni cabeceras de sesión al backend", async () => {
    fetchMock.mockResolvedValue(png())
    await pedir("3", { headers: { cookie: "sesion=secreto", authorization: "Bearer x" } })
    const init = (fetchMock.mock.calls[0][1] ?? {}) as RequestInit
    const cabeceras = new Headers(init.headers)
    expect(cabeceras.get("cookie")).toBeNull()
    expect(cabeceras.get("authorization")).toBeNull()
    expect(init.credentials === undefined || init.credentials === "omit" || init.credentials === "same-origin").toBe(true)
  })
})
