import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ rol: "admin" as string | null }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.rol ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/calificaciones/api", async (original) => ({
  ...(await original<typeof import("@/lib/calificaciones/api")>()),
  crearPlantilla: vi.fn(),
  editarPlantilla: vi.fn(),
  activarPlantilla: vi.fn(),
  desactivarPlantilla: vi.fn(),
}))

import * as api from "@/lib/calificaciones/api"
import { activarPlantillaAction, crearPlantillaAction, desactivarPlantillaAction, editarPlantillaAction } from "@/lib/calificaciones/actions"
import {
  aCentesimas,
  aPlantilla,
  aPlantillas,
  cuerpoPlantilla,
  leerPuntos,
  mensajeErrorPlantilla,
  sumarCentesimas,
  textoCentesimas,
  textoPuntosApi,
  validarPlantilla,
  type FormularioPlantilla,
} from "@/lib/calificaciones/tipos"
import { buscarRuta } from "@/lib/modules"

const cat = (nombre: string, puntos: string, i = 0) => ({ clave: `c${i}`, nombre, puntos })
const form = (nombre: string, categorias: Array<[string, string]>): FormularioPlantilla => ({ nombre, categorias: categorias.map(([n, p], i) => cat(n, p, i)) })

describe("suma en centésimas", () => {
  it("suma sin errores de coma flotante", () => {
    expect(sumarCentesimas(["6,67", "6,67", "6,66"].map(leerPuntos))).toBe(2000)
    expect(sumarCentesimas(["33,33", "33,33", "33,34"].map(leerPuntos))).toBe(10_000)
    // En coma flotante 0.1 + 0.2 no es 0.3; en centésimas sí.
    expect(sumarCentesimas([leerPuntos("0,1"), leerPuntos("0,2")])).toBe(30)
  })
  it("ignora los puntos todavía no válidos", () => {
    expect(sumarCentesimas([leerPuntos("abc"), leerPuntos("10")])).toBe(1000)
  })
  it("muestra con coma decimal es-EC", () => {
    expect(textoCentesimas(3333)).toBe("33,33")
    expect(textoCentesimas(2000)).toBe("20")
    expect(textoCentesimas(2050)).toBe("20,50")
    expect(textoCentesimas(5)).toBe("0,05")
    expect(textoPuntosApi("33.33")).toBe("33,33")
    expect(textoPuntosApi("100.00")).toBe("100")
    expect(textoPuntosApi("x")).toBe("—")
  })
})

describe("lectura de puntos", () => {
  it("acepta coma o punto y hasta 2 decimales", () => {
    expect(leerPuntos("6,67")).toBe(667)
    expect(leerPuntos("6.67")).toBe(667)
    expect(leerPuntos(" 10 ")).toBe(1000)
    expect(leerPuntos("0,5")).toBe(50)
  })
  it("rechaza lo que no es un decimal válido", () => {
    for (const x of ["", "abc", "1,234", "-1", "1,2,3", ",5", "1e2", null, 5]) expect(leerPuntos(x), String(x)).toBeNull()
  })
  it("aCentesimas lee los strings del backend", () => {
    expect(aCentesimas("33.33")).toBe(3333)
    expect(aCentesimas("100.00")).toBe(10_000)
    expect(aCentesimas(null)).toBeNull()
  })
})

describe("validación del formulario", () => {
  it("acepta una plantilla válida aunque no sume 100 (una inactiva puede ser borrador)", () => {
    expect(validarPlantilla(form("Estándar", [["Tareas", "40"], ["Examen", "30"]])).ok).toBe(true)
  })
  it("el nombre es obligatorio", () => {
    expect(validarPlantilla(form("  ", [["A", "10"]])).nombre).toMatch(/nombre/)
  })
  it("detecta nombres repetidos sin distinguir mayúsculas ni espacios", () => {
    const v = validarPlantilla(form("P", [["Tareas", "50"], ["  tareas ", "50"], ["TAREAS", "0,01"]]))
    expect(v.ok).toBe(false)
    expect(v.categorias[0].nombre).toBeNull()
    expect(v.categorias[1].nombre).toMatch(/otra categoría/)
    expect(v.categorias[2].nombre).toMatch(/otra categoría/)
  })
  it("pide de 1 a 20 categorías", () => {
    expect(validarPlantilla({ nombre: "P", categorias: [] }).general).toMatch(/al menos una/)
    const veintiuna = Array.from({ length: 21 }, (_, i) => cat(`C${i}`, "1", i))
    expect(validarPlantilla({ nombre: "P", categorias: veintiuna }).general).toMatch(/hasta 20/)
    expect(validarPlantilla({ nombre: "P", categorias: veintiuna.slice(0, 20) }).ok).toBe(true)
  })
  it("los puntos van de 0,01 a 100 con hasta 2 decimales", () => {
    const e = (p: string) => validarPlantilla(form("P", [["A", p]])).categorias[0].puntos
    expect(e("0")).not.toBeNull()
    expect(e("0,00")).not.toBeNull()
    expect(e("0,01")).toBeNull()
    expect(e("100")).toBeNull()
    expect(e("100,01")).not.toBeNull()
    expect(e("1,234")).not.toBeNull()
    expect(e("")).not.toBeNull()
  })
  it("limita el nombre a 100 caracteres", () => {
    expect(validarPlantilla(form("x".repeat(101), [["A", "1"]])).nombre).toMatch(/100/)
    expect(validarPlantilla(form("P", [["x".repeat(101), "1"]])).categorias[0].nombre).toMatch(/100/)
  })
})

describe("cuerpo enviado", () => {
  it("recorta los nombres y envía los puntos como número con 2 decimales", () => {
    expect(cuerpoPlantilla(form("  Estándar ", [[" Tareas ", "33,33"], ["Examen", "66.67"]]))).toEqual({
      nombre: "Estándar",
      categorias: [{ nombre: "Tareas", puntos: 33.33 }, { nombre: "Examen", puntos: 66.67 }],
    })
  })
})

describe("adaptadores defensivos", () => {
  it("toleran nulos y datos incompletos", () => {
    expect(aPlantillas(null)).toEqual({ plantillas: [] })
    expect(aPlantillas({ plantillas: null })).toEqual({ plantillas: [] })
    const p = aPlantilla(null)
    expect(p).toMatchObject({ id: "", nombre: "", estado: "inactiva", version: 1, totalPuntos: "0.00", categorias: [] })
    expect(aPlantilla({ categorias: [null, { nombre: "A", puntos: null }] }).categorias).toHaveLength(2)
  })
  it("ordena las categorías, normaliza los puntos y calcula el total si falta", () => {
    const p = aPlantilla({
      id: "p1", nombre: "N", estado: "activa", version: 3,
      categorias: [{ id: "b", nombre: "B", puntos: "33.34", orden: 1 }, { id: "a", nombre: "A", puntos: 66.66, orden: 0 }],
    })
    expect(p.categorias.map((c) => c.nombre)).toEqual(["A", "B"])
    expect(p.totalPuntos).toBe("100.00")
    expect(p.estado).toBe("activa")
  })
})

describe("mensajes", () => {
  it("traduce los códigos conocidos y conserva el mensaje del servidor para la suma", () => {
    expect(mensajeErrorPlantilla("categoria-duplicada", "x")).toMatch(/mismo nombre/)
    expect(mensajeErrorPlantilla("suma-distinta-de-100", "Las categorías suman 90,00.")).toBe("Las categorías suman 90,00.")
    expect(mensajeErrorPlantilla("otro", "Mensaje del backend")).toBe("Mensaje del backend")
  })
})

describe("acciones de servidor", () => {
  const ok = { ok: true as const, datos: { plantilla: aPlantilla({}) } }
  beforeEach(() => {
    estado.rol = "admin"
    vi.mocked(api.crearPlantilla).mockReset().mockResolvedValue(ok)
    vi.mocked(api.editarPlantilla).mockReset().mockResolvedValue(ok)
    vi.mocked(api.activarPlantilla).mockReset().mockResolvedValue(ok)
    vi.mocked(api.desactivarPlantilla).mockReset().mockResolvedValue(ok)
  })

  it("crea enviando solo los campos conocidos", async () => {
    const r = await crearPlantillaAction({ ...form("P", [["A", "100"]]), extra: 1 } as FormularioPlantilla)
    expect(r).toEqual({ ok: true })
    expect(api.crearPlantilla).toHaveBeenCalledWith({ nombre: "P", categorias: [{ nombre: "A", puntos: 100 }] })
  })
  it("no llama al backend con datos inválidos", async () => {
    const r = await crearPlantillaAction(form("P", [["A", "0"], ["a", "5"]]))
    expect(r.ok).toBe(false)
    expect(api.crearPlantilla).not.toHaveBeenCalled()
  })
  it.each([["tutor"], ["coordinador"], ["postulante"], [null]])("exige rol administrador (%s)", async (rol) => {
    estado.rol = rol
    expect((await crearPlantillaAction(form("P", [["A", "100"]]))).ok).toBe(false)
    expect((await editarPlantillaAction("abc123", form("P", [["A", "100"]]))).ok).toBe(false)
    expect((await activarPlantillaAction("abc123")).ok).toBe(false)
    expect((await desactivarPlantillaAction("abc123")).ok).toBe(false)
    expect(api.crearPlantilla).not.toHaveBeenCalled()
    expect(api.activarPlantilla).not.toHaveBeenCalled()
  })
  it("rechaza ids no válidos", async () => {
    expect((await activarPlantillaAction("../x")).ok).toBe(false)
    expect(api.activarPlantilla).not.toHaveBeenCalled()
  })
  it("traduce el error del backend", async () => {
    vi.mocked(api.activarPlantilla).mockResolvedValue({ ok: false, estado: 409, error: "suma-distinta-de-100", mensaje: "Las categorías suman 90." })
    expect(await activarPlantillaAction("abc123")).toEqual({ ok: false, mensaje: "Las categorías suman 90." })
    vi.mocked(api.activarPlantilla).mockResolvedValue({ ok: false, estado: 409, error: "ya-activa", mensaje: "x" })
    expect(await activarPlantillaAction("abc123")).toMatchObject({ ok: false, mensaje: expect.stringMatching(/ya está activa/) })
  })
})

describe("registro en lib/modules.ts", () => {
  it("/calificaciones está implementada, es del administrador e incluye los cierres por curso", () => {
    const r = buscarRuta("/calificaciones")
    expect(r).toMatchObject({ estado: "implementada", roles: ["admin"] })
    expect(r?.incluira?.join(" ")).toMatch(/Cierre y publicación/)
    expect(r?.pendientes?.join(" ") ?? "").not.toMatch(/Cierres por curso/)
  })
})
