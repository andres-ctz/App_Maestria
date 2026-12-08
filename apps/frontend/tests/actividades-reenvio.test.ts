import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sesion = vi.hoisted(() => ({ actual: null as null | { rolActivo: string } }))
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "am_sesion" ? { value: "tok-demo" } : undefined) }),
  headers: async () => ({ get: (n: string) => (n === "user-agent" ? "Navegador/1.0" : null) }),
}))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => sesion.actual }))

import { origenPermitido, limitarBytes, rutaBackendAdjunto, rutaBackendArchivoIntento, SUBIDAS } from "@/lib/actividades/rutas-api"
import { reenviarSubida, servirDescarga } from "@/lib/actividades/reenvio"

const API = "http://backend.test/api/v1"

function peticion(opciones: { origen?: string | null; host?: string; tipo?: string | null; cuerpo?: BodyInit | null; largo?: string; metodo?: string } = {}) {
  const h = new Headers()
  if (opciones.origen !== null) h.set("origin", opciones.origen ?? "http://localhost:3000")
  h.set("host", opciones.host ?? "localhost:3000")
  if (opciones.tipo !== null) h.set("content-type", opciones.tipo ?? "multipart/form-data; boundary=----abc")
  if (opciones.largo) h.set("content-length", opciones.largo)
  const cuerpo = opciones.cuerpo === undefined ? "------abc\r\ncontenido\r\n------abc--" : opciones.cuerpo
  return new Request("http://localhost:3000/subidas/actividades/a1/intentos", { method: opciones.metodo ?? "POST", headers: h, body: cuerpo, ...(cuerpo ? { duplex: "half" } : {}) } as RequestInit)
}

beforeEach(() => {
  vi.stubEnv("AUTH_BACKEND_URL", API)
  sesion.actual = { rolActivo: "postulante" }
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("origen de las subidas", () => {
  it("solo vale el propio sitio", () => {
    const h = (o: string | null, host = "localhost:3000", extra: Record<string, string> = {}) => new Headers({ ...(o ? { origin: o } : {}), host, ...extra })
    expect(origenPermitido(h("http://localhost:3000"))).toBe(true)
    expect(origenPermitido(h("https://app.example", "app.example"))).toBe(true)
    expect(origenPermitido(h("https://app.example", "interno:3000", { "x-forwarded-host": "app.example" }))).toBe(true)
    expect(origenPermitido(h(null))).toBe(false)
    expect(origenPermitido(h("https://evil.example"))).toBe(false)
    expect(origenPermitido(h("http://localhost:3001"))).toBe(false)
    expect(origenPermitido(h("null"))).toBe(false)
    expect(origenPermitido(h("no es una url"))).toBe(false)
    expect(origenPermitido(new Headers({ origin: "http://localhost:3000" }))).toBe(false)
  })
})

describe("reenvío de subidas", () => {
  it("rechaza sin Origin, con otro Origin y con método distinto de POST, sin llamar al backend", async () => {
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    expect((await reenviarSubida(peticion({ origen: null }), "intento", "a1")).status).toBe(403)
    expect((await reenviarSubida(peticion({ origen: "https://evil.example" }), "intento", "a1")).status).toBe(403)
    const m = await reenviarSubida(peticion({ metodo: "PUT" }), "intento", "a1")
    expect(m.status).toBe(405)
    expect((await m.json()).error).toBe("metodo-no-permitido")
    expect(f).not.toHaveBeenCalled()
  })

  it("exige sesión, el rol correcto, un id válido y un multipart", async () => {
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    sesion.actual = null
    expect((await reenviarSubida(peticion(), "intento", "a1")).status).toBe(401)
    for (const rol of ["tutor", "admin", "coordinador"]) {
      sesion.actual = { rolActivo: rol }
      expect((await reenviarSubida(peticion(), "intento", "a1")).status, rol).toBe(403)
    }
    sesion.actual = { rolActivo: "postulante" }
    expect((await reenviarSubida(peticion(), "adjunto", "a1")).status).toBe(403)
    for (const id of ["../x", "a/b", "", "a".repeat(41), undefined]) expect((await reenviarSubida(peticion(), "intento", id)).status, String(id)).toBe(404)
    expect((await reenviarSubida(peticion({ tipo: "application/json" }), "intento", "a1")).status).toBe(415)
    expect((await reenviarSubida(peticion({ tipo: null }), "intento", "a1")).status).toBe(415)
    expect(f).not.toHaveBeenCalled()
  })

  it("rechaza un Content-Length que supera el máximo o no es un número", async () => {
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    const r = await reenviarSubida(peticion({ largo: String(SUBIDAS.intento.maxBytes + 1) }), "intento", "a1")
    expect(r.status).toBe(413)
    expect((await r.json()).error).toBe("archivo-grande")
    const l = await reenviarSubida(peticion({ largo: "abc" }), "intento", "a1")
    expect(l.status).toBe(400)
    expect((await l.json()).error).toBe("longitud-invalida")
    expect(f).not.toHaveBeenCalled()
  })

  it("reenvía el cuerpo EN FLUJO con duplex half, el tipo con su delimitador y la cookie de sesión", async () => {
    let recibido: RequestInit & { duplex?: string } = {}
    let url = ""
    const f = vi.fn(async (u: string, init: RequestInit) => {
      url = u
      recibido = init
      // Consume el flujo como lo haría el backend.
      const lector = (init.body as ReadableStream<Uint8Array>).getReader()
      let total = 0
      for (;;) {
        const { done, value } = await lector.read()
        if (done) break
        total += value.byteLength
      }
      return new Response(JSON.stringify({ intento: { numero: 1 }, total }), { status: 201, headers: { "content-type": "application/json" } })
    })
    vi.stubGlobal("fetch", f)
    const cuerpo = "------abc\r\ncontenido\r\n------abc--"
    const r = await reenviarSubida(peticion({ cuerpo }), "intento", "a1")
    expect(r.status).toBe(201)
    expect(await r.json()).toMatchObject({ intento: { numero: 1 }, total: cuerpo.length })
    expect(url).toBe(`${API}/mi-curso/actividades/a1/intentos`)
    expect(recibido.duplex).toBe("half")
    expect(recibido.method).toBe("POST")
    // Es un flujo (no una cadena ni un buffer cargado en memoria).
    expect(recibido.body).toBeInstanceOf(ReadableStream)
    const cab = recibido.headers as Record<string, string>
    expect(cab["content-type"]).toBe("multipart/form-data; boundary=----abc")
    expect(cab.cookie).toBe("am_sesion=tok-demo")
    // D-330: el agente del navegador llega al backend para la auditoría (sin proxies de confianza no se reenvía IP).
    expect(cab["user-agent"]).toBe("Navegador/1.0")
    expect(cab["x-forwarded-for"]).toBeUndefined()
  })

  it("el adjunto del tutor va a su ruta y devuelve los errores del backend tal cual", async () => {
    sesion.actual = { rolActivo: "tutor" }
    const f = vi.fn(async (..._a: unknown[]) => new Response(JSON.stringify({ error: "demasiados-adjuntos", mensaje: "x" }), { status: 409 }))
    vi.stubGlobal("fetch", f)
    const r = await reenviarSubida(peticion(), "adjunto", "a1")
    expect(r.status).toBe(409)
    expect((await r.json()).error).toBe("demasiados-adjuntos")
    expect(f.mock.calls[0][0]).toBe(`${API}/tutor/actividades/a1/adjuntos`)
    expect(r.headers.get("cache-control")).toBe("no-store")
  })

  it("si el cuerpo supera el máximo sin Content-Length, se corta el flujo y responde 413", async () => {
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      const lector = (init.body as ReadableStream<Uint8Array>).getReader()
      for (;;) if ((await lector.read()).done) break
      return new Response("{}")
    })
    vi.stubGlobal("fetch", f)
    const grande = new Uint8Array(SUBIDAS.adjunto.maxBytes + 10)
    sesion.actual = { rolActivo: "tutor" }
    const r = await reenviarSubida(peticion({ cuerpo: grande }), "adjunto", "a1")
    expect(r.status).toBe(413)
  })

  it("la subida de un documento de postulación pide dos ids, solo al postulante, y va a su ruta", async () => {
    const f = vi.fn(async (..._a: unknown[]) => new Response(JSON.stringify({ postulacion: { id: "p1" } }), { status: 201 }))
    vi.stubGlobal("fetch", f)
    expect((await reenviarSubida(peticion(), "postulacion", "p1")).status).toBe(404)
    expect((await reenviarSubida(peticion(), "postulacion", "p1", "../r")).status).toBe(404)
    sesion.actual = { rolActivo: "tutor" }
    expect((await reenviarSubida(peticion(), "postulacion", "p1", "r1")).status).toBe(403)
    sesion.actual = { rolActivo: "postulante" }
    expect((await reenviarSubida(peticion(), "postulacion", "p1", "r1")).status).toBe(201)
    expect(f.mock.calls[0][0]).toBe(`${API}/mis-postulaciones/p1/documentos/r1/archivos`)
  })

  it("un corte por tiempo responde 504 con su propio código", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new DOMException("timeout", "TimeoutError"))))
    const r = await reenviarSubida(peticion(), "intento", "a1")
    expect(r.status).toBe(504)
    expect((await r.json()).error).toBe("tiempo-agotado")
  })

  it("un rechazo temprano del backend con cuerpo grande devuelve su 409, no un 503", async () => {
    // El backend responde sin leer el cuerpo entero (p. ej. actividad cerrada).
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "actividad-cerrada", mensaje: "x" }), { status: 409 })))
    const r = await reenviarSubida(peticion({ cuerpo: new Uint8Array(1024 * 1024) }), "intento", "a1")
    expect(r.status).toBe(409)
    expect((await r.json()).error).toBe("actividad-cerrada")
  })

  it("sin backend configurado, 503", async () => {
    vi.stubEnv("AUTH_BACKEND_URL", "")
    expect((await reenviarSubida(peticion(), "intento", "a1")).status).toBe(503)
  })

  it("si el backend no responde, 503", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))))
    expect((await reenviarSubida(peticion(), "intento", "a1")).status).toBe(503)
  })
})

describe("limitarBytes", () => {
  const fuente = (...trozos: number[]) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        for (const n of trozos) c.enqueue(new Uint8Array(n))
        c.close()
      },
    })
  const consumir = async (s: ReadableStream<Uint8Array>) => {
    const l = s.getReader()
    let total = 0
    for (;;) {
      const { done, value } = await l.read()
      if (done) return total
      total += value.byteLength
    }
  }

  it("deja pasar hasta el máximo", async () => {
    const { flujo, excedido } = limitarBytes(4)
    expect(await consumir(fuente(2, 2).pipeThrough(flujo))).toBe(4)
    expect(excedido()).toBe(false)
  })

  it("corta el flujo y marca el exceso", async () => {
    const { flujo, excedido } = limitarBytes(4)
    await expect(consumir(fuente(2, 3).pipeThrough(flujo))).rejects.toThrow()
    expect(excedido()).toBe(true)
  })
})

describe("rutas de descarga por rol", () => {
  it("el adjunto usa el prefijo del rol activo", () => {
    expect(rutaBackendAdjunto("tutor", "a1", "f1")).toBe("/tutor/actividades/a1/adjuntos/f1")
    expect(rutaBackendAdjunto("postulante", "a1", "f1")).toBe("/mi-curso/actividades/a1/adjuntos/f1")
    expect(rutaBackendAdjunto("admin", "a1", "f1")).toBe("/actividades/a1/adjuntos/f1")
    expect(rutaBackendAdjunto("coordinador", "a1", "f1")).toBe("/actividades/a1/adjuntos/f1")
  })

  it("el archivo de un intento usa el prefijo del rol activo", () => {
    expect(rutaBackendArchivoIntento("tutor", "i1", "f1")).toBe("/tutor/intentos/i1/archivos/f1")
    expect(rutaBackendArchivoIntento("postulante", "i1", "f1")).toBe("/mi-curso/actividades/intentos/i1/archivos/f1")
    expect(rutaBackendArchivoIntento("admin", "i1", "f1")).toBe("/intentos/i1/archivos/f1")
  })

  it("ids con formato inválido no producen ruta (sin recorrido de directorios)", () => {
    for (const mal of ["../x", "a/b", "a%2Fb", "a b", "", "a".repeat(41), undefined, null, 5]) {
      expect(rutaBackendAdjunto("tutor", mal, "f1"), String(mal)).toBeNull()
      expect(rutaBackendAdjunto("tutor", "a1", mal), String(mal)).toBeNull()
      expect(rutaBackendArchivoIntento("postulante", mal, "f1"), String(mal)).toBeNull()
    }
  })

  it("servirDescarga reenvía el archivo como adjunto, con nosniff y sin guardar en caché", async () => {
    sesion.actual = { rolActivo: "tutor" }
    const f = vi.fn(async (..._a: unknown[]) => new Response("PDF", { status: 200, headers: { "content-type": "application/pdf", "content-disposition": "attachment; filename*=UTF-8''prueba.pdf", "content-length": "3" } }))
    vi.stubGlobal("fetch", f)
    const r = await servirDescarga((rol) => rutaBackendAdjunto(rol, "a1", "f1"))
    expect(r.status).toBe(200)
    expect(r.headers.get("content-disposition")).toMatch(/^attachment/)
    expect(r.headers.get("x-content-type-options")).toBe("nosniff")
    expect(r.headers.get("cache-control")).toBe("private, no-store")
    expect(f.mock.calls[0][0]).toBe(`${API}/tutor/actividades/a1/adjuntos/f1`)
    expect((f.mock.calls[0][1] as { headers: Record<string, string> }).headers["user-agent"]).toBe("Navegador/1.0")
  })

  it("servirDescarga propaga el 401 del backend como 401", async () => {
    sesion.actual = { rolActivo: "tutor" }
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401 })))
    expect((await servirDescarga((rol) => rutaBackendAdjunto(rol, "a1", "f1"))).status).toBe(401)
  })

  it("servirDescarga: sin sesión 401, id inválido 404, 404 del backend 404 y otros errores 403", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })))
    sesion.actual = null
    expect((await servirDescarga((rol) => rutaBackendAdjunto(rol, "a1", "f1"))).status).toBe(401)
    sesion.actual = { rolActivo: "postulante" }
    expect((await servirDescarga((rol) => rutaBackendAdjunto(rol, "../x", "f1"))).status).toBe(404)
    expect((await servirDescarga((rol) => rutaBackendAdjunto(rol, "a1", "f1"))).status).toBe(404)
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 403 })))
    expect((await servirDescarga((rol) => rutaBackendAdjunto(rol, "a1", "f1"))).status).toBe(403)
  })
})
