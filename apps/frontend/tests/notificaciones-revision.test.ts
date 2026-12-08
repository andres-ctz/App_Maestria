import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ sesion: true, rol: "admin", modo: "backend", enviado: [] as unknown[], respuestaGuardar: { ok: true, datos: [] } as unknown, contador: 3 }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.sesion ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/auth/constants", () => ({ modoAuth: () => estado.modo }))
vi.mock("@/lib/notificaciones/api", async (original) => ({
  ...(await original<typeof import("@/lib/notificaciones/api")>()),
  contarNotificaciones: vi.fn(async () => ({ ok: true, datos: estado.contador })),
  listarNotificaciones: vi.fn(async () => ({ ok: true, datos: { notificaciones: [], total: 0, pagina: 1, tamano: 5 } })),
  guardarConfiguracion: vi.fn(async (c: unknown) => (estado.enviado.push(c), estado.respuestaGuardar)),
}))

import { contadorNotificacionesAction, guardarConfiguracionAction, recientesNotificacionesAction } from "@/lib/notificaciones/actions"
import { enlaceInterno, TIPOS } from "@/lib/notificaciones/tipos"
import { crearSondeo, ESPERA_MINIMA_MS, type RespuestaContador } from "@/lib/notificaciones/sondeo"

beforeEach(() => {
  estado.sesion = true
  estado.rol = "admin"
  estado.modo = "backend"
  estado.enviado = []
  estado.respuestaGuardar = { ok: true, datos: [] }
})

describe("TIPOS frente al enum del backend", () => {
  it("coincide con TipoNotificacion de schema.prisma", () => {
    const esquema = readFileSync(join(process.cwd(), "../backend/prisma/schema.prisma"), "utf-8")
    const bloque = /enum TipoNotificacion \{([^}]*)\}/.exec(esquema)?.[1] ?? ""
    const valores = bloque
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("@@") && !l.startsWith("//"))
    expect(valores.length).toBeGreaterThan(0)
    expect(Object.keys(TIPOS).sort()).toEqual([...valores].sort())
  })
})

describe("enlaceInterno, casos adversos", () => {
  it.each(["/a%5Cb", "/a%5cb", "/%2F%2Fevil.example", "/%2f%2Fevil.example", "/a%3Ab", "/a%3ab", "/%2E%2e/x", "/a b", "/a b", "/a　b", "/a b"])("rechaza %j", (e) => expect(enlaceInterno(e)).toBeNull())
  it("limita la longitud a 500", () => {
    expect(enlaceInterno("/" + "a".repeat(499))).not.toBeNull()
    expect(enlaceInterno("/" + "a".repeat(500))).toBeNull()
  })
})

describe("acciones del contador y de recientes", () => {
  it("en demostración no hay bandeja", async () => {
    estado.modo = "demo"
    expect(await contadorNotificacionesAction()).toEqual({ sinLeer: null })
    expect(await recientesNotificacionesAction()).toEqual({ disponible: false })
  })
  it("sin sesión no hay bandeja", async () => {
    estado.sesion = false
    expect(await contadorNotificacionesAction()).toEqual({ sinLeer: null })
    expect(await recientesNotificacionesAction()).toEqual({ disponible: false })
  })
  it("con sesión devuelve el contador y las recientes", async () => {
    expect(await contadorNotificacionesAction()).toEqual({ sinLeer: 3 })
    expect(await recientesNotificacionesAction()).toEqual({ disponible: true, sinLeer: 3, recientes: [] })
  })
})

describe("configuración", () => {
  it("la acción envía lo que se le pasa (el componente envía solo lo cambiado)", async () => {
    await guardarConfiguracionAction([{ categoria: "admisiones", activo: false }])
    expect(estado.enviado).toEqual([[{ categoria: "admisiones", activo: false }]])
  })
  it("el componente solo manda las categorías cambiadas", () => {
    const fuente = readFileSync(join(process.cwd(), "components/notificaciones/configuracion.tsx"), "utf-8")
    expect(fuente).toMatch(/guardarConfiguracionAction\(cambios\.map/)
  })
  it("traduce el 409 desactivada-por-la-institucion", async () => {
    estado.respuestaGuardar = { ok: false, estado: 409, error: "desactivada-por-la-institucion", mensaje: "x" }
    const r = await guardarConfiguracionAction([{ categoria: "admisiones", activo: true }])
    expect(r).toEqual({ ok: false, mensaje: expect.stringContaining("desactivada por la institución") })
  })
})

describe("sondeo del contador", () => {
  function montar(respuestas: RespuestaContador[] = [{ tipo: "ok", sinLeer: 1 }]) {
    const reloj = { t: 100_000, visible: true }
    const liberar: (() => void)[] = []
    const rec = { consultas: 0, recibidos: [] as number[], caducadas: 0 }
    const s = crearSondeo({
      consultar: () => {
        const r = respuestas[Math.min(rec.consultas, respuestas.length - 1)]
        rec.consultas++
        return new Promise((res) => liberar.push(() => res(r)))
      },
      alRecibir: (n) => rec.recibidos.push(n),
      alCaducar: () => rec.caducadas++,
      visible: () => reloj.visible,
      ahora: () => reloj.t,
    })
    return { s, reloj, rec, liberar }
  }
  const tic = () => new Promise((r) => setTimeout(r, 0))

  it("no solapa consultas", async () => {
    const { s, rec, liberar } = montar()
    const a = s.pedir()
    void s.pedir()
    void s.pedir()
    expect(rec.consultas).toBe(1)
    liberar[0]()
    await a
    expect(rec.recibidos).toEqual([1])
  })
  it("respeta la espera mínima, salvo al forzar", async () => {
    const { s, reloj, rec, liberar } = montar()
    const a = s.pedir()
    liberar[0]()
    await a
    reloj.t += ESPERA_MINIMA_MS - 1
    await s.pedir()
    expect(rec.consultas).toBe(1)
    reloj.t += 1
    const b = s.pedir()
    expect(rec.consultas).toBe(2)
    liberar[1]()
    await b
    const c = s.pedir(true)
    expect(rec.consultas).toBe(3)
    liberar[2]()
    await c
  })
  it("un forzado durante una consulta se repite al terminar, sin solapar", async () => {
    const { s, rec, liberar } = montar()
    const a = s.pedir()
    void s.pedir(true)
    expect(rec.consultas).toBe(1)
    liberar[0]()
    await tic()
    expect(rec.consultas).toBe(2)
    liberar[1]()
    await a
  })
  it("no consulta con la pestaña oculta", async () => {
    const { s, reloj, rec } = montar()
    reloj.visible = false
    await s.pedir()
    await s.pedir(true)
    expect(rec.consultas).toBe(0)
  })
  it("se detiene con 401 y avisa una vez", async () => {
    const { s, reloj, rec, liberar } = montar([{ tipo: "sesion-caducada" }])
    const a = s.pedir()
    liberar[0]()
    await a
    expect(rec.caducadas).toBe(1)
    expect(s.detenido()).toBe(true)
    reloj.t += 10 * ESPERA_MINIMA_MS
    await s.pedir(true)
    expect(rec.consultas).toBe(1)
  })
  it("un error no detiene el sondeo", async () => {
    const { s, reloj, rec, liberar } = montar([{ tipo: "error" }])
    const a = s.pedir()
    liberar[0]()
    await a
    reloj.t += ESPERA_MINIMA_MS
    void s.pedir()
    expect(rec.consultas).toBe(2)
    expect(rec.caducadas).toBe(0)
  })
})
