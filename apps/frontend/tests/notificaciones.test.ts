import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ sesion: true, modo: "backend", enlace: "/mi-curso" as unknown, redirigido: null as string | null }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/navigation", () => ({
  redirect: (d: string) => {
    estado.redirigido = d
    throw new Error("NEXT_REDIRECT")
  },
}))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.sesion ? { rolActivo: "postulante" } : null) }))
vi.mock("@/lib/auth/constants", () => ({ modoAuth: () => estado.modo }))
vi.mock("@/lib/notificaciones/api", async (original) => ({
  ...(await original<typeof import("@/lib/notificaciones/api")>()),
  abrirNotificacion: vi.fn(async () => ({ ok: true, datos: { enlace: estado.enlace } })),
  contarNotificaciones: vi.fn(),
  listarNotificaciones: vi.fn(),
}))

import { abrirNotificacionAction } from "@/lib/notificaciones/actions"
import { puedeAcceder } from "@/lib/access"
import { buscarRuta } from "@/lib/modules"
import {
  aContador,
  aNotificacion,
  aPaginaNotificaciones,
  enlaceInterno,
  hrefBandeja,
  nombreCampana,
  paginaDeConsulta,
  soloNoLeidasDeConsulta,
  textoCategoria,
  textoInsignia,
  textoPagina,
  totalPaginas,
  CATEGORIAS,
  etiquetaCategoria,
} from "@/lib/notificaciones/tipos"

const fecha = { iso: "2026-12-05T20:30:00.000Z", texto: "05/12/2026 15:30", local: "2026-12-05T15:30" }

describe("enlaceInterno", () => {
  it.each(["/mi-curso", "/estudiante/calificaciones", "/postulaciones?x=1#a"])("acepta %s", (e) => expect(enlaceInterno(e)).toBe(e))
  it.each(["//evil.example", "http://evil.example", "https://x", "javascript:alert(1)", "/../etc", "/a/../b", "/a\\b", "/a b", "mi-curso", "", "/a:b", "/%2e%2e/x", "/\tx", null, undefined, 5])("rechaza %s", (e) => expect(enlaceInterno(e)).toBeNull())
})

describe("adaptadores", () => {
  it("normalizan nulos y descartan lo inválido", () => {
    expect(aNotificacion(null)).toBeNull()
    expect(aNotificacion({ id: "../x" })).toBeNull()
    const n = aNotificacion({ id: "abc", titulo: null, cuerpo: null, categoria: null, enlace: "//evil", creadaEn: null, leida: undefined })
    expect(n).toMatchObject({ id: "abc", titulo: "Notificación", cuerpo: "", enlace: null, creadaEn: null, leida: false })
  })
  it("la página tolera formas rotas", () => {
    expect(aPaginaNotificaciones(null)).toBeNull()
    expect(aPaginaNotificaciones({ notificaciones: [null, { id: "a" }], total: "x" })).toMatchObject({ notificaciones: [{ id: "a" }], total: 1, pagina: 1, tamano: 20 })
    expect(aPaginaNotificaciones({ notificaciones: [{ id: "a", creadaEn: fecha, enlace: "/mi-curso", leida: true }], total: 41, pagina: 2, tamano: 20 })?.notificaciones[0]).toMatchObject({ creadaEn: fecha, enlace: "/mi-curso", leida: true })
  })
  it("el contador exige un número", () => {
    expect(aContador({ sinLeer: 3 })).toBe(3)
    expect(aContador({ sinLeer: -1 })).toBeNull()
    expect(aContador({ sinLeer: "3" })).toBeNull()
    expect(aContador(null)).toBeNull()
  })
  it("las 14 categorías tienen etiqueta en español y una desconocida cae en «Notificación»", () => {
    for (const c of CATEGORIAS) expect(etiquetaCategoria[c].length).toBeGreaterThan(3)
    expect(textoCategoria("calificaciones")).toBe("Calificaciones")
    expect(textoCategoria("toString")).toBe("Notificación")
    expect(textoCategoria("otra")).toBe("Notificación")
  })
})

describe("campana", () => {
  it("nombre accesible e insignia", () => {
    expect(nombreCampana(null)).toBe("Notificaciones")
    expect(nombreCampana(0)).toBe("Notificaciones, sin notificaciones nuevas")
    expect(nombreCampana(7)).toBe("Notificaciones, 7 sin leer")
    expect(nombreCampana(150)).toBe("Notificaciones, más de 99 sin leer")
    expect(textoInsignia(0)).toBe("")
    expect(textoInsignia(99)).toBe("99")
    expect(textoInsignia(100)).toBe("99+")
  })
})

describe("bandeja: filtro y paginación en la URL", () => {
  it("construye y lee la consulta", () => {
    expect(hrefBandeja(false, 1)).toBe("/notificaciones")
    expect(hrefBandeja(true, 1)).toBe("/notificaciones?sin-leer=1")
    expect(hrefBandeja(true, 3)).toBe("/notificaciones?sin-leer=1&pagina=3")
    expect(hrefBandeja(false, 2)).toBe("/notificaciones?pagina=2")
    expect(soloNoLeidasDeConsulta("1")).toBe(true)
    expect(soloNoLeidasDeConsulta(["1"])).toBe(true)
    expect(soloNoLeidasDeConsulta("0")).toBe(false)
    expect(paginaDeConsulta("4")).toBe(4)
    expect(paginaDeConsulta("0")).toBe(1)
    expect(paginaDeConsulta("-2")).toBe(1)
    expect(paginaDeConsulta(undefined)).toBe(1)
    expect(totalPaginas(41, 20)).toBe(3)
    expect(totalPaginas(0, 20)).toBe(1)
    expect(textoPagina(2, 41, 20)).toBe("Página 2 de 3")
  })
})

describe("abrirNotificacionAction", () => {
  beforeEach(() => {
    estado.sesion = true
    estado.modo = "backend"
    estado.enlace = "/mi-curso"
    estado.redirigido = null
  })
  it("redirige al enlace interno", async () => {
    await expect(abrirNotificacionAction("n1")).rejects.toThrow("NEXT_REDIRECT")
    expect(estado.redirigido).toBe("/mi-curso")
  })
  it.each(["//evil.example", "http://evil.example", "javascript:alert(1)", "/a/../b", null])("no redirige a %s", async (e) => {
    estado.enlace = e
    expect(await abrirNotificacionAction("n1")).toEqual({ ok: true })
    expect(estado.redirigido).toBeNull()
  })
  it("rechaza ids inválidos, falta de sesión y modo demostración", async () => {
    expect((await abrirNotificacionAction("../x")).ok).toBe(false)
    estado.sesion = false
    expect((await abrirNotificacionAction("n1")).ok).toBe(false)
    estado.sesion = true
    estado.modo = "demo"
    expect((await abrirNotificacionAction("n1")).ok).toBe(false)
  })
})

describe("registro de /notificaciones", () => {
  it("es una ruta implementada para todos los roles", () => {
    const r = buscarRuta("/notificaciones")!
    expect(r.estado).toBe("implementada")
    for (const rol of ["admin", "coordinador", "tutor", "postulante"] as const) expect(r.roles).toContain(rol)
    expect(puedeAcceder("/notificaciones", "tutor")).toBe(true)
  })
  it("la página existe", () => {
    expect(readFileSync(join(process.cwd(), "app/(app)/notificaciones/page.tsx"), "utf-8")).toContain("BandejaNotificaciones")
  })
})
