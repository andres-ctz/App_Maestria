import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sesion = vi.hoisted(() => ({ actual: null as null | { rolActivo: string } }))
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "am_sesion" ? { value: "tok-demo" } : undefined) }),
  headers: async () => ({ get: (n: string) => (n === "user-agent" ? "Navegador/1.0" : null) }),
}))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => sesion.actual }))

import { GET } from "@/app/descargas/mi-curso/[matriculaId]/reporte-final/route"

const API = "http://backend.test/api/v1"
const pedir = (matriculaId = "m1") => GET(new Request(`http://localhost:3000/descargas/mi-curso/${matriculaId}/reporte-final`), { params: Promise.resolve({ matriculaId }) })

beforeEach(() => {
  vi.stubEnv("AUTH_BACKEND_URL", API)
  sesion.actual = { rolActivo: "postulante" }
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("manejador /descargas/mi-curso/<matrícula>/reporte-final", () => {
  it("sin sesión 401; con otro rol 403; sin llamar al backend", async () => {
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    sesion.actual = null
    expect((await pedir()).status).toBe(401)
    for (const rol of ["admin", "coordinador", "tutor"]) {
      sesion.actual = { rolActivo: rol }
      expect((await pedir()).status).toBe(403)
    }
    expect(f).not.toHaveBeenCalled()
  })

  it("reenvía la sesión, escapa el identificador y devuelve el PDF sin caché y con nosniff", async () => {
    const f = vi.fn(async () => new Response("%PDF-1.7", { status: 200, headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="reporte-final-20261207-2230.pdf"' } }))
    vi.stubGlobal("fetch", f)
    const r = await pedir("a/b")
    expect(r.status).toBe(200)
    expect(r.headers.get("content-type")).toBe("application/pdf")
    expect(r.headers.get("cache-control")).toBe("private, no-store")
    expect(r.headers.get("x-content-type-options")).toBe("nosniff")
    expect(r.headers.get("content-disposition")).toContain("reporte-final-20261207-2230.pdf")
    const [url, init] = f.mock.calls[0] as unknown as [string, { headers: Record<string, string>; cache: string }]
    expect(url).toBe(`${API}/mi-curso/calificaciones/a%2Fb/reporte-final`)
    expect(init.cache).toBe("no-store")
    expect(init.headers.cookie).toContain("tok-demo")
  })

  it("404 si la matrícula es ajena o retirada, 409 si no está disponible, 429 por exceso y 503 sin servicio", async () => {
    for (const [estado, esperado] of [[404, 404], [409, 409], [429, 429], [403, 403], [500, 403]] as const) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: estado })))
      const r = await pedir()
      expect([estado, r.status]).toEqual([estado, esperado])
      expect(r.headers.get("cache-control")).toBe("no-store")
    }
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("caído"))))
    expect((await pedir()).status).toBe(503)
  })
})
