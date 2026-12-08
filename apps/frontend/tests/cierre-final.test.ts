import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sesion = vi.hoisted(() => ({ actual: null as null | { rolActivo: string; cuenta: { roles: string[] } } }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }))
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => sesion.actual }))

import { reasignarCoordinadorAction } from "@/lib/institucional/actions"
import { buscarRuta } from "@/lib/modules"
import { aPreferencia, agruparPreferencias, cuerpoPreferencias, MOTIVO_SIN_INTERRUPTOR, preferenciaEditable, textoTipo, TIPOS } from "@/lib/notificaciones/tipos"

const API = "http://backend.test/api/v1"

describe("D-426: aviso del cierre de la convocatoria", () => {
  it("el tipo convocatoria_cerrada tiene su etiqueta", () => {
    expect(TIPOS.convocatoria_cerrada).toBe("Cierre de la convocatoria")
    expect(textoTipo("convocatoria_cerrada")).toBe("Cierre de la convocatoria")
  })
})

describe("D-431: «Documentos pendientes» sin interruptor propio", () => {
  const fila = (categoria: string, canal: string) => aPreferencia({ categoria, canal, etiqueta: "x", activo: true, activoInstitucion: true, editable: true })!

  it("no es editable ni se envía al guardar, aunque el backend lo marque editable", () => {
    const docs = [fila("documentos_pendientes", "interna"), fila("documentos_pendientes", "correo")]
    expect(docs.every((p) => !preferenciaEditable(p))).toBe(true)
    const otra = fila("calificaciones", "interna")
    expect(preferenciaEditable(otra)).toBe(true)
    expect(cuerpoPreferencias([...docs, otra], {}).preferencias).toEqual([{ categoria: "calificaciones", canal: "interna", activo: true }])
  })

  it("la fila agrupada conserva la categoría para mostrar el texto", () => {
    expect(agruparPreferencias([fila("documentos_pendientes", "interna")])[0].categoria).toBe("documentos_pendientes")
    expect(MOTIVO_SIN_INTERRUPTOR).toBe("Se avisa junto con las solicitudes de corrección")
  })
})

describe("rutas D-425 y D-430", () => {
  it("/perfil y /tutores están implementadas; /tutores solo para administración y coordinación", () => {
    expect(buscarRuta("/perfil")?.estado).toBe("implementada")
    const t = buscarRuta("/tutores")
    expect(t?.estado).toBe("implementada")
    expect([...(t?.roles ?? [])].sort()).toEqual(["admin", "coordinador"])
  })
})

describe("D-429: reasignar coordinador", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_BACKEND_URL", API)
    sesion.actual = { rolActivo: "admin", cuenta: { roles: ["admin"] } }
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    sesion.actual = null
  })

  it("llama a POST /asignaciones-coordinador/:id/reasignar con el nuevo coordinador y el motivo", async () => {
    const f = vi.fn(async (..._a: unknown[]) => Response.json({ anterior: {}, nueva: {} }))
    vi.stubGlobal("fetch", f)
    expect(await reasignarCoordinadorAction("a1", "u2", "  Licencia  ")).toEqual({ ok: true })
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${API}/asignaciones-coordinador/a1/reasignar`)
    expect(init.method).toBe("POST")
    expect(JSON.parse(String(init.body))).toEqual({ coordinadorId: "u2", motivo: "Licencia" })
  })

  it("el motivo es opcional", async () => {
    const f = vi.fn(async (..._a: unknown[]) => Response.json({}))
    vi.stubGlobal("fetch", f)
    await reasignarCoordinadorAction("a1", "u2", "")
    expect(JSON.parse(String((f.mock.calls[0] as [string, RequestInit])[1].body))).toEqual({ coordinadorId: "u2" })
  })

  it("exige elegir coordinador y no llama sin hacerlo", async () => {
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    expect(await reasignarCoordinadorAction("a1", "", "")).toMatchObject({ ok: false })
    expect(f).not.toHaveBeenCalled()
  })

  it("solo el administrador (experiencia de usuario; el backend lo exige de nuevo)", async () => {
    sesion.actual = { rolActivo: "coordinador", cuenta: { roles: ["coordinador"] } }
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    expect(await reasignarCoordinadorAction("a1", "u2", "")).toMatchObject({ ok: false })
    expect(f).not.toHaveBeenCalled()
  })

  it("muestra el error del backend (asignación no vigente)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "conflicto", mensaje: "La asignación ya no está vigente." }, { status: 409 })))
    expect(await reasignarCoordinadorAction("a1", "u2", "")).toEqual({ ok: false, mensaje: "La asignación ya no está vigente." })
  })
})
