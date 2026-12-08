import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sesion = vi.hoisted(() => ({ actual: null as null | { rolActivo: string } }))
// unstable_cache solo existe dentro de Next: en la prueba ejecuta la función sin guardar nada.
vi.mock("next/cache", () => ({ unstable_cache: (fn: (...a: unknown[]) => unknown) => fn, updateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => sesion.actual }))

import { existsSync } from "node:fs"
import { join } from "node:path"
import { SUBIDAS } from "@/lib/actividades/rutas-api"
import { reenviarSubida } from "@/lib/actividades/reenvio"
import { puedeAcceder } from "@/lib/access"
import { esRutaPublica, buscarRuta, RUTAS } from "@/lib/modules"
import { obtenerConfiguracionPublica } from "@/lib/institucion/publica"
import { interpretarRespuestaLogotipo } from "@/lib/institucion/subida-cliente"
import {
  aConfiguracionAdministracion,
  aConfiguracionInicial,
  aConfiguracionPublica,
  CONFIGURACION_PREDETERMINADA,
  cuerpoDatos,
  urlLogotipo,
  validarArchivoLogotipo,
  validarFormulario,
  versionLogotipoValida,
  type DatosFormulario,
} from "@/lib/institucion/tipos"
import { institucion } from "@/lib/config/institucion"

const API = "http://backend.test/api/v1"
const valido: DatosFormulario = { nombre: "Universidad Ficticia", unidad: "Escuela de Posgrado", correo: "contacto@posgrado.example", telefono: "+593 2 000 0000", direccion: "Quito", sitioWeb: "https://posgrado.example", textoDocumentos: "Documento generado por el sistema" }
const vacio: DatosFormulario = { nombre: "Precursus", unidad: "", correo: "", telefono: "", direccion: "", sitioWeb: "", textoDocumentos: "" }

describe("validación del formulario (mismas reglas que el backend)", () => {
  it("acepta datos válidos y los opcionales vacíos", () => {
    expect(validarFormulario(valido)).toEqual({})
    expect(validarFormulario(vacio)).toEqual({})
  })

  it("el nombre es obligatorio, de 2 a 150 caracteres, tras recortar espacios", () => {
    expect(validarFormulario({ ...vacio, nombre: "   " }).nombre).toMatch(/Escribe el nombre/)
    expect(validarFormulario({ ...vacio, nombre: " a " }).nombre).toMatch(/al menos 2/)
    expect(validarFormulario({ ...vacio, nombre: "ab" }).nombre).toBeUndefined()
    expect(validarFormulario({ ...vacio, nombre: "a".repeat(150) }).nombre).toBeUndefined()
    expect(validarFormulario({ ...vacio, nombre: "a".repeat(151) }).nombre).toMatch(/150/)
  })

  it("límites de unidad, dirección y texto para documentos", () => {
    expect(validarFormulario({ ...vacio, unidad: "u".repeat(151) }).unidad).toMatch(/150/)
    expect(validarFormulario({ ...vacio, unidad: "u".repeat(150) }).unidad).toBeUndefined()
    expect(validarFormulario({ ...vacio, direccion: "d".repeat(301) }).direccion).toMatch(/300/)
    expect(validarFormulario({ ...vacio, direccion: "d".repeat(300) }).direccion).toBeUndefined()
    expect(validarFormulario({ ...vacio, textoDocumentos: "t".repeat(301) }).textoDocumentos).toMatch(/300/)
  })

  it("correo: formato y 254 caracteres", () => {
    for (const c of ["sin-arroba", "a@b", "a b@c.example", "@c.example"]) expect(validarFormulario({ ...vacio, correo: c }).correo, c).toMatch(/correo válido/)
    expect(validarFormulario({ ...vacio, correo: `${"a".repeat(250)}@x.example` }).correo).toMatch(/254/)
  })

  it("teléfono: ^\\+?[0-9 ()-]{7,20}$", () => {
    for (const t of ["abc1234567", "123456", "+593 2 000 0000 0000 00", "++5932000000", "593-2000-000x"]) expect(validarFormulario({ ...vacio, telefono: t }).telefono, t).toMatch(/teléfono/i)
    for (const t of ["+593 2 000 0000", "(02) 000-0000", "0999999999"]) expect(validarFormulario({ ...vacio, telefono: t }).telefono, t).toBeUndefined()
  })

  it("sitio web: solo https con dominio y sin credenciales", () => {
    for (const s of ["http://posgrado.example", "javascript:alert(1)", "posgrado.example", "https://", "https://localhost", "https://u:p@posgrado.example", "ftp://posgrado.example"]) {
      expect(validarFormulario({ ...vacio, sitioWeb: s }).sitioWeb, s).toMatch(/https:\/\//)
    }
    expect(validarFormulario({ ...vacio, sitioWeb: `https://posgrado.example/${"a".repeat(300)}` }).sitioWeb).toMatch(/300/)
    expect(validarFormulario({ ...vacio, sitioWeb: "https://posgrado.example/inicio" }).sitioWeb).toBeUndefined()
  })

  it("el cuerpo recorta espacios y omite los vacíos (reemplazo completo con la versión leída)", () => {
    expect(cuerpoDatos(7, { ...vacio, nombre: "  Mi institución  ", correo: " " })).toEqual({ version: 7, nombre: "Mi institución", unidad: undefined, correo: undefined, telefono: undefined, direccion: undefined, sitioWeb: undefined, textoDocumentos: undefined })
  })
})

describe("logotipo en el navegador", () => {
  it("acepta PNG, JPG, JPEG y SVG de hasta 2 MB", () => {
    for (const n of ["a.png", "a.JPG", "a.jpeg", "A.SVG"]) expect(validarArchivoLogotipo({ name: n, size: 1000 }), n).toBeNull()
    expect(validarArchivoLogotipo({ name: "a.png", size: 2 * 1024 * 1024 })).toBeNull()
  })

  it("rechaza otros formatos, archivos vacíos y los que pasan de 2 MB", () => {
    expect(validarArchivoLogotipo({ name: "a.gif", size: 10 })).toMatch(/formato/i)
    expect(validarArchivoLogotipo({ name: "a", size: 10 })).toMatch(/formato/i)
    expect(validarArchivoLogotipo({ name: "a.png", size: 0 })).toMatch(/vacío/)
    expect(validarArchivoLogotipo({ name: "a.png", size: 2 * 1024 * 1024 + 1 })).toMatch(/2 MB/)
  })

  it("la URL pública usa solo una versión entera y la `v` se valida", () => {
    expect(urlLogotipo(3)).toBe("/descargas/institucion/logotipo?v=3")
    for (const v of ["1", "12", "999999999"]) expect(versionLogotipoValida(v), v).toBe(true)
    for (const v of ["", "0", "01", "-1", "1.5", "1000000000", "1a", "../x", null, 3]) expect(versionLogotipoValida(v), String(v)).toBe(false)
  })

  it("interpreta las respuestas de la subida con mensajes en español", () => {
    expect(interpretarRespuestaLogotipo(200, { version: 3 })).toEqual({ ok: true })
    expect(interpretarRespuestaLogotipo(409, { error: "version-obsoleta", mensaje: "Otro administrador…" })).toMatchObject({ ok: false, error: "version-obsoleta" })
    expect(interpretarRespuestaLogotipo(413, { message: "File too large" })).toMatchObject({ error: "archivo-grande", mensaje: expect.stringContaining("2 MB") })
    expect(interpretarRespuestaLogotipo(400, { error: "svg-no-permitido", mensaje: "El SVG contiene elementos no permitidos." })).toMatchObject({ error: "svg-no-permitido", mensaje: "El SVG contiene elementos no permitidos." })
    expect(interpretarRespuestaLogotipo(403, {})).toMatchObject({ mensaje: expect.stringContaining("permiso") })
    expect(interpretarRespuestaLogotipo(500, null)).toMatchObject({ ok: false, mensaje: expect.stringContaining("Inténtalo") })
  })
})

describe("lectura de las respuestas del backend", () => {
  const publica = { version: 4, nombre: "Universidad Ficticia", unidad: null, contacto: { correo: "a@b.example", telefono: null, direccion: null, sitioWeb: null }, logotipo: { url: "/institucion/logotipo?v=4", ancho: 512, alto: 128, version: 4 } }
  it("pública", () => {
    expect(aConfiguracionPublica(publica)).toEqual({ version: 4, nombre: "Universidad Ficticia", unidad: null, contacto: { correo: "a@b.example", telefono: null, direccion: null, sitioWeb: null }, logotipo: { ancho: 512, alto: 128, version: 4 }, colores: { principal: null, acento: null } })
    expect(aConfiguracionPublica({ ...publica, logotipo: null })?.logotipo).toBeNull()
    expect(aConfiguracionPublica({ ...publica, nombre: "" })).toBeNull()
    expect(aConfiguracionPublica(null)).toBeNull()
  })
  it("administración", () => {
    const admin = { ...publica, textoDocumentos: "Pie", informacionConfirmada: true, confirmadaEn: { iso: "2026-12-01T10:00:00.000Z", texto: "01/12/2026 05:00", local: "x" }, actualizadoEn: { iso: "2026-12-02T10:00:00.000Z", texto: "02/12/2026 05:00", local: "x" }, actualizadoPor: { nombre: "Ana Pérez" } }
    expect(aConfiguracionAdministracion(admin)).toMatchObject({ textoDocumentos: "Pie", informacionConfirmada: true, actualizadoPor: "Ana Pérez", actualizadoEn: { texto: "02/12/2026 05:00" } })
    expect(aConfiguracionAdministracion({ ...admin, actualizadoEn: null })).toBeNull()
  })
  it("configuración inicial: rechaza enlaces externos", () => {
    const base = { clave: "informacion", etiqueta: "Información institucional", completo: false, cantidad: null, ruta: "/configuracion" }
    expect(aConfiguracionInicial({ completo: false, pasos: [base] })?.pasos).toHaveLength(1)
    expect(aConfiguracionInicial({ completo: false, pasos: [{ ...base, ruta: "//evil.example" }] })).toBeNull()
    expect(aConfiguracionInicial({ completo: false, pasos: [{ ...base, ruta: "https://evil.example" }] })).toBeNull()
  })
})

describe("lectura pública con valores predeterminados", () => {
  beforeEach(() => vi.stubEnv("AUTH_BACKEND_URL", API))
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("los predeterminados son los de lib/config/institucion.ts", () => {
    expect(CONFIGURACION_PREDETERMINADA).toMatchObject({ nombre: institucion.nombre, unidad: institucion.unidad, logotipo: null })
  })

  it("sin backend (modo demostración) no consulta nada y devuelve los predeterminados", async () => {
    vi.stubEnv("AUTH_BACKEND_URL", "")
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    expect(await obtenerConfiguracionPublica()).toBe(CONFIGURACION_PREDETERMINADA)
    expect(f).not.toHaveBeenCalled()
  })

  it("con backend lee /institucion sin cookies ni sesión", async () => {
    const f = vi.fn(async () => Response.json({ version: 2, nombre: "Universidad Ficticia", unidad: "Posgrado", contacto: {}, logotipo: null }))
    vi.stubGlobal("fetch", f)
    expect(await obtenerConfiguracionPublica()).toMatchObject({ nombre: "Universidad Ficticia", version: 2 })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`${API}/institucion`)
    expect(JSON.stringify(init.headers ?? {}).toLowerCase()).not.toContain("cookie")
  })

  it("si el backend falla, no responde o devuelve algo inválido, usa los predeterminados", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 500 })))
    expect(await obtenerConfiguracionPublica()).toBe(CONFIGURACION_PREDETERMINADA)
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("caído") }))
    expect(await obtenerConfiguracionPublica()).toBe(CONFIGURACION_PREDETERMINADA)
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ nombre: 3 })))
    expect(await obtenerConfiguracionPublica()).toBe(CONFIGURACION_PREDETERMINADA)
  })
})

describe("rutas de la configuración institucional", () => {
  it("/configuracion, /configuracion/inicial y /configuracion/retencion están registradas, implementadas y son solo del administrador", () => {
    for (const ruta of ["/configuracion", "/configuracion/inicial", "/configuracion/retencion"]) {
      const r = buscarRuta(ruta)
      expect(r?.estado, ruta).toBe("implementada")
      expect(r?.roles, ruta).toEqual(["admin"])
      expect(r?.publica, ruta).toBeUndefined()
      for (const rol of ["coordinador", "tutor", "postulante"] as const) expect(puedeAcceder(ruta, rol, { situacion: { tienePostulaciones: true, tieneMatricula: true } }), `${ruta} ${rol}`).toBe(false)
      expect(puedeAcceder(ruta, "admin"), ruta).toBe(true)
      expect(existsSync(join(process.cwd(), "app", "(app)", ...ruta.split("/").filter(Boolean), "page.tsx")), ruta).toBe(true)
    }
    expect(RUTAS.filter((r) => r.ruta.startsWith("/configuracion"))).toHaveLength(3)
  })

  it("el logotipo es público solo en su ruta exacta y no abre nada más", () => {
    expect(esRutaPublica("/descargas/institucion/logotipo")).toBe(true)
    expect(esRutaPublica("/descargas/institucion/logotipo?v=3")).toBe(true)
    for (const ruta of ["/descargas/institucion", "/descargas/institucion/", "/descargas/institucion/logotipo/x", "/descargas/institucion/otro", "/descargas/institucion/logotipoX", "/descargas/institucion/../matriculas", "/institucion/logotipo", "/configuracion", "/configuracion/inicial", "/subidas/institucion/logotipo"]) {
      expect(esRutaPublica(ruta), ruta).toBe(false)
    }
    expect(existsSync(join(process.cwd(), "app", "descargas", "institucion", "logotipo", "route.ts"))).toBe(true)
  })
})

describe("subida del logotipo: /subidas/institucion/logotipo", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_BACKEND_URL", API)
    sesion.actual = { rolActivo: "admin" }
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  const peticion = (origen = "http://localhost:3000") =>
    new Request("http://localhost:3000/subidas/institucion/logotipo", {
      method: "POST",
      headers: { origin: origen, host: "localhost:3000", "content-type": "multipart/form-data; boundary=----abc" },
      body: "------abc\r\nx\r\n------abc--",
      duplex: "half",
    } as RequestInit)

  it("va al endpoint de administración, solo para el administrador, con tope de 2 MB más el margen", () => {
    expect(SUBIDAS["logotipo-institucional"].roles).toEqual(["admin"])
    expect(SUBIDAS["logotipo-institucional"].ids).toBe(0)
    expect(SUBIDAS["logotipo-institucional"].ruta([])).toBe("/administracion/institucion/logotipo")
    expect(SUBIDAS["logotipo-institucional"].maxBytes).toBe(3 * 1024 * 1024)
  })

  it("reenvía la subida del administrador y rechaza a los demás roles y orígenes ajenos", async () => {
    const f = vi.fn(async () => Response.json({ version: 2 }))
    vi.stubGlobal("fetch", f)
    expect((await reenviarSubida(peticion(), "logotipo-institucional")).status).toBe(200)
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe(`${API}/administracion/institucion/logotipo`)
    for (const rol of ["coordinador", "tutor", "postulante"]) {
      sesion.actual = { rolActivo: rol }
      expect((await reenviarSubida(peticion(), "logotipo-institucional")).status, rol).toBe(403)
    }
    sesion.actual = { rolActivo: "admin" }
    expect((await reenviarSubida(peticion("http://evil.example"), "logotipo-institucional")).status).toBe(403)
    sesion.actual = null
    expect((await reenviarSubida(peticion(), "logotipo-institucional")).status).toBe(401)
    expect(f).toHaveBeenCalledTimes(1)
  })
})

describe("colores institucionales (D-386)", () => {
  it("sin colores o con valores inválidos no genera CSS", async () => {
    const { generarCssTema } = await import("@/lib/institucion/tema")
    expect(generarCssTema(null)).toBe("")
    expect(generarCssTema({ principal: null, acento: null })).toBe("")
    expect(generarCssTema({ principal: "rojo", acento: "#fff" })).toBe("")
    expect(generarCssTema({ principal: "#0a3d62;}body{display:none", acento: null })).toBe("")
  })

  it("con color principal sobrescribe las variables en :root y .dark sin tocar --primary-foreground", async () => {
    const { generarCssTema } = await import("@/lib/institucion/tema")
    const css = generarCssTema({ principal: "#0A3D62", acento: null })
    expect(css).toContain(":root{--primary:#0a3d62;--chart-1:#0a3d62;--sidebar-primary:#0a3d62;")
    expect(css).toContain(".dark{--primary:oklch(from #0a3d62 0.72 c h)")
    for (const v of ["--ring", "--sidebar-ring", "--chart-1", "--sidebar-primary"]) expect(css).toContain(v)
    expect(css).not.toContain("--primary-foreground")
    expect(css).not.toContain("--accent")
  })

  it("con acento añade --accent y --sidebar-accent suavizados; un acento inválido se ignora", async () => {
    const { generarCssTema } = await import("@/lib/institucion/tema")
    const css = generarCssTema({ principal: "#0a3d62", acento: "#e0f2fe" })
    expect(css).toContain("--accent:oklch(from #e0f2fe 0.94 min(c, 0.04) h)")
    expect(css).toContain("--accent:oklch(from #e0f2fe 0.29 min(c, 0.05) h)")
    expect(css).toContain("--sidebar-accent:")
    expect(generarCssTema({ principal: "#0a3d62", acento: "x" })).not.toContain("--accent")
  })

  it("contraste: igual que el backend (#767676 pasa, #777777 y el amarillo no) y el aviso lo explica", async () => {
    const { avisoContraste, contrasteContraBlanco } = await import("@/lib/institucion/tema")
    expect(contrasteContraBlanco("#000000")).toBeCloseTo(21, 1)
    expect(avisoContraste("#767676")).toBeNull()
    expect(avisoContraste("#777777")).toContain("4,5:1")
    expect(avisoContraste("#ffff00")).toContain("más oscuro")
    expect(avisoContraste("no-es-color")).toBeNull()
  })

  it("la configuración pública lee los colores y tolera su ausencia o valores inválidos", () => {
    const base = { version: 1, nombre: "X", unidad: null, contacto: {}, logotipo: null }
    expect(aConfiguracionPublica(base)?.colores).toEqual({ principal: null, acento: null })
    expect(aConfiguracionPublica({ ...base, colores: { principal: "#0A3D62", acento: "malo" } })?.colores).toEqual({ principal: "#0a3d62", acento: null })
    expect(CONFIGURACION_PREDETERMINADA.colores).toEqual({ principal: null, acento: null })
  })
})
