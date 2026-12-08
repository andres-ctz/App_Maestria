import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sesion = vi.hoisted(() => ({ actual: null as null | { rolActivo: string; cuenta: { roles: string[] } } }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }))
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => sesion.actual }))

import { guardarContactoAction, guardarPerfilAction, quitarContactoAction } from "@/lib/perfil/actions"
import { actualizarContacto, crearContacto, guardarPerfil, obtenerPerfil, quitarContacto } from "@/lib/perfil/api"
import { aPerfil, cuerpoContacto, cuerpoPerfil, fechaVista, hoyIso, validarContacto, validarPerfil } from "@/lib/perfil/tipos"
import { buscarRuta } from "@/lib/modules"

const API = "http://backend.test/api/v1"
const perfilApi = {
  usuario: { id: "u1", nombres: "Ana", apellidos: "Pérez", tipoIdentificacion: "cedula", numeroIdentificacion: "9912345678", correo: "ana@posgrado.example", telefono: "+593 99 123 4567", fechaNacimiento: "1990-05-01", direccion: null, protegida: false },
  contactos: [{ id: "c1", nombre: "Luis Pérez", parentesco: "Hermano", telefono: "+593 98 765 4321", correo: null }],
}

describe("adaptadores y validaciones", () => {
  it("aPerfil normaliza y descarta lo inválido", () => {
    const p = aPerfil({ ...perfilApi, contactos: [...perfilApi.contactos, { nombre: "sin id" }, 7] })
    expect(p?.contactos).toHaveLength(1)
    expect(p?.usuario.direccion).toBeNull()
    expect(aPerfil({ usuario: {} })).toBeNull()
    expect(aPerfil(null)).toBeNull()
    expect(aPerfil({ ...perfilApi, usuario: { ...perfilApi.usuario, fechaNacimiento: "01/05/1990" } })?.usuario.fechaNacimiento).toBeNull()
  })

  it("muestra las fechas en DD/MM/AAAA", () => {
    expect(fechaVista("1990-05-01")).toBe("01/05/1990")
    expect(fechaVista(null)).toBe("")
  })

  it("hoy se calcula en la zona de Guayaquil", () => {
    expect(hoyIso(new Date("2026-12-09T03:30:00Z"))).toBe("2026-12-08")
  })

  it("valida teléfono, fecha y dirección", () => {
    const base = { telefono: "+593 99 123 4567", fechaNacimiento: "", direccion: "" }
    expect(validarPerfil(base, "2026-12-08")).toEqual({})
    expect(validarPerfil({ ...base, telefono: "abc" }, "2026-12-08").telefono).toBeDefined()
    expect(validarPerfil({ ...base, fechaNacimiento: "2026-12-09" }, "2026-12-08").fechaNacimiento).toMatch(/futura/)
    expect(validarPerfil({ ...base, fechaNacimiento: "2026-02-30" }, "2026-12-08").fechaNacimiento).toMatch(/válida/)
    expect(validarPerfil({ ...base, direccion: "x".repeat(301) }, "2026-12-08").direccion).toBeDefined()
  })

  it("el cuerpo del PUT solo lleva los tres campos y vacío es null", () => {
    expect(cuerpoPerfil({ telefono: " +593 99 123 4567 ", fechaNacimiento: "", direccion: "  " })).toEqual({ telefono: "+593 99 123 4567", fechaNacimiento: null, direccion: null })
  })

  it("valida los contactos de emergencia", () => {
    expect(validarContacto({ nombre: "Luis", parentesco: "", telefono: "+593 98 765 4321", correo: "" })).toEqual({})
    const e = validarContacto({ nombre: " ", parentesco: "", telefono: "1", correo: "no-es-correo" })
    expect(Object.keys(e).sort()).toEqual(["correo", "nombre", "telefono"])
    expect(cuerpoContacto({ nombre: " Luis ", parentesco: "", telefono: "+593 98 765 4321", correo: "" })).toEqual({ nombre: "Luis", parentesco: null, telefono: "+593 98 765 4321", correo: null })
  })

  it("/perfil está implementada y abierta a todos los roles", () => {
    const r = buscarRuta("/perfil")
    expect(r?.estado).toBe("implementada")
    expect([...(r?.roles ?? [])].sort()).toEqual(["admin", "coordinador", "postulante", "tutor"])
  })
})

describe("llamadas al backend", () => {
  beforeEach(() => vi.stubEnv("AUTH_BACKEND_URL", API))
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  function simular(respuesta: Response) {
    const f = vi.fn(async (..._args: unknown[]) => respuesta)
    vi.stubGlobal("fetch", f)
    return f
  }

  it("lee el perfil de /mi-cuenta", async () => {
    const f = simular(Response.json(perfilApi))
    const r = await obtenerPerfil()
    expect(r.ok && r.datos.usuario.correo).toBe("ana@posgrado.example")
    expect(f.mock.calls[0][0]).toBe(`${API}/mi-cuenta`)
  })

  it("una respuesta inesperada no se da por buena", async () => {
    simular(Response.json({ otra: 1 }))
    const r = await obtenerPerfil()
    expect(r.ok).toBe(false)
  })

  it("guarda con PUT y solo los tres campos", async () => {
    const f = simular(Response.json(perfilApi))
    await guardarPerfil({ telefono: "+593 99 123 4567", fechaNacimiento: "1990-05-01", direccion: "Quito" })
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${API}/mi-cuenta`)
    expect(init.method).toBe("PUT")
    expect(Object.keys(JSON.parse(String(init.body))).sort()).toEqual(["direccion", "fechaNacimiento", "telefono"])
  })

  it("crea, edita y quita contactos en sus rutas", async () => {
    const datos = { nombre: "Luis", parentesco: "", telefono: "+593 98 765 4321", correo: "" }
    const f = simular(Response.json({ id: "c9", nombre: "Luis", telefono: "+593 98 765 4321" }))
    await crearContacto(datos)
    await actualizarContacto("c9", datos)
    expect(f.mock.calls.map((c) => [c[0], (c[1] as RequestInit).method])).toEqual([
      [`${API}/mi-cuenta/contactos-emergencia`, "POST"],
      [`${API}/mi-cuenta/contactos-emergencia/c9`, "PUT"],
    ])
    const g = simular(new Response(null, { status: 204 }))
    await quitarContacto("c9")
    expect(g.mock.calls[0][0]).toBe(`${API}/mi-cuenta/contactos-emergencia/c9/quitar`)
  })

  it("el máximo de tres contactos lo devuelve el backend (409) y se muestra", async () => {
    simular(Response.json({ error: "limite", mensaje: "Ya tienes tres contactos." }, { status: 409 }))
    const r = await crearContacto({ nombre: "Luis", parentesco: "", telefono: "+593 98 765 4321", correo: "" })
    expect(!r.ok && r.mensaje).toBe("Ya tienes tres contactos.")
  })
})

describe("acciones", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_BACKEND_URL", API)
    sesion.actual = { rolActivo: "postulante", cuenta: { roles: ["postulante"] } }
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    sesion.actual = null
  })

  it("sin sesión no llaman al backend", async () => {
    sesion.actual = null
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    expect((await guardarPerfilAction({ telefono: "+593 99 123 4567", fechaNacimiento: "", direccion: "" })).ok).toBe(false)
    expect((await quitarContactoAction("c1")).ok).toBe(false)
    expect(f).not.toHaveBeenCalled()
  })

  it("en modo demostración (sin backend) no guardan nada", async () => {
    vi.stubEnv("AUTH_BACKEND_URL", "")
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    expect((await guardarContactoAction(null, { nombre: "Luis", parentesco: "", telefono: "+593 98 765 4321", correo: "" })).ok).toBe(false)
    expect(f).not.toHaveBeenCalled()
  })

  it("rechazan datos inválidos antes de llamar y ante un id sospechoso", async () => {
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    expect(await guardarPerfilAction({ telefono: "x", fechaNacimiento: "", direccion: "" })).toMatchObject({ ok: false })
    expect(await guardarContactoAction("../x", { nombre: "Luis", parentesco: "", telefono: "+593 98 765 4321", correo: "" })).toMatchObject({ ok: false })
    expect(await quitarContactoAction("a/b")).toMatchObject({ ok: false })
    expect(f).not.toHaveBeenCalled()
  })

  it("guardan con la sesión del backend", async () => {
    const f = vi.fn(async (..._a: unknown[]) => Response.json(perfilApi))
    vi.stubGlobal("fetch", f)
    expect(await guardarPerfilAction({ telefono: "+593 99 123 4567", fechaNacimiento: "", direccion: "" })).toEqual({ ok: true })
    expect(f).toHaveBeenCalledTimes(1)
  })
})
