import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sesion = vi.hoisted(() => ({ actual: null as null | { rolActivo: string } }))
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "am_sesion" ? { value: "tok-demo" } : undefined) }),
  headers: async () => ({ get: (n: string) => (n === "user-agent" ? "Navegador/1.0" : null) }),
}))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => sesion.actual }))

import { GET } from "@/app/descargas/reportes/[tipo]/route"
import { FORMATOS_EXPORTACION, TITULOS_REPORTE, filtrosDeExportacion, hrefReporte, nombreDeContentDisposition, tipoReporteValido, urlExportacionReporte } from "@/lib/reportes/tipos"

const API = "http://backend.test/api/v1"
const pedir = (tipo: string, consulta: string) => GET(new Request(`http://localhost:3000/descargas/reportes/${tipo}?${consulta}`), { params: Promise.resolve({ tipo }) })

beforeEach(() => {
  vi.stubEnv("AUTH_BACKEND_URL", API)
  sesion.actual = { rolActivo: "admin" }
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("enlaces y filtros de exportación", () => {
  it("la URL lleva el formato y solo los filtros con valor, y escapa el tipo", () => {
    expect(urlExportacionReporte("matriculas", "xlsx", { programaId: "p1", estado: "" })).toBe("/descargas/reportes/matriculas?formato=xlsx&programaId=p1")
    expect(urlExportacionReporte("documentos-pendientes", "pdf", {})).toBe("/descargas/reportes/documentos-pendientes?formato=pdf")
  })
  it("solo se reenvían los filtros conocidos con forma válida; nunca pagina ni tamano", () => {
    const q = new URLSearchParams("programaId=p1&pagina=3&tamano=100&intruso=x&desde=2026-12-01&hasta=01/12/2026&estado=en_revision&cursoId=a b&incluirRetiradas=true")
    expect(filtrosDeExportacion(q)).toEqual({ programaId: "p1", desde: "2026-12-01", estado: "en_revision", incluirRetiradas: "true" })
  })
  it("los límites coinciden con los del backend (D-349) y el tipo se valida", () => {
    expect(FORMATOS_EXPORTACION.xlsx.limite).toBe(10_000)
    expect(FORMATOS_EXPORTACION.pdf.limite).toBe(2_000)
    expect(tipoReporteValido("listas-espera")).toBe(true)
    for (const mal of ["", "../x", "A", "ab", "x".repeat(31), "a/b"]) expect(tipoReporteValido(mal)).toBe(false)
  })
  it("el botón Exportar de Estudiantes conserva los filtros", () => {
    expect(hrefReporte("estudiantes", { programaId: "p1", incluirRetiradas: "true" })).toBe("/reportes/estudiantes?programaId=p1&incluirRetiradas=true")
  })
})

describe("manejador /descargas/reportes/<tipo>", () => {
  it("sin sesión 401; postulante 403; sin llamar al backend", async () => {
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    sesion.actual = null
    expect((await pedir("matriculas", "formato=xlsx")).status).toBe(401)
    sesion.actual = { rolActivo: "postulante" }
    expect((await pedir("matriculas", "formato=xlsx")).status).toBe(403)
    expect(f).not.toHaveBeenCalled()
  })

  it("rechaza tipo y formato inválidos sin llamar al backend", async () => {
    const f = vi.fn()
    vi.stubGlobal("fetch", f)
    expect((await pedir("A_b", "formato=xlsx")).status).toBe(404)
    expect((await pedir("matriculas", "formato=csv")).status).toBe(400)
    expect((await pedir("matriculas", "")).status).toBe(400)
    expect(f).not.toHaveBeenCalled()
  })

  it("gestión y tutor llaman a su ruta, con la sesión y solo los filtros conocidos, y transmiten el archivo", async () => {
    const f = vi.fn(async () => new Response("%PDF-1.3", { status: 200, headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="reporte-matriculas-20261206-1030.pdf"' } }))
    vi.stubGlobal("fetch", f)
    const r = await pedir("matriculas", "formato=pdf&programaId=p1&pagina=2&intruso=1")
    expect(r.status).toBe(200)
    expect(r.headers.get("content-type")).toBe("application/pdf")
    expect(r.headers.get("content-disposition")).toContain("reporte-matriculas-20261206-1030.pdf")
    expect(r.headers.get("x-content-type-options")).toBe("nosniff")
    expect(r.headers.get("cache-control")).toContain("no-store")
    expect(await r.text()).toBe("%PDF-1.3")
    const [url, init] = f.mock.calls[0] as unknown as [string, { headers: Record<string, string> }]
    expect(url).toBe(`${API}/reportes/matriculas/exportar?formato=pdf&programaId=p1`)
    expect(init.headers.cookie).toContain("tok-demo")

    sesion.actual = { rolActivo: "tutor" }
    await pedir("cursos", "formato=xlsx")
    expect((f.mock.calls[1] as unknown as [string])[0]).toBe(`${API}/tutor/reportes/cursos/exportar?formato=xlsx`)
  })

  it("propaga 422 con el mensaje del backend, 429 y 404 como textos entendibles", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "demasiadas-filas", mensaje: "El reporte tiene 2500 filas y el máximo para PDF es 2000. Acota los filtros." }, { status: 422 })))
    const r = await pedir("matriculas", "formato=pdf")
    expect(r.status).toBe(422)
    expect(r.headers.get("content-type")).toContain("text/plain")
    expect(await r.text()).toContain("2500 filas")
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 429 })))
    expect((await pedir("matriculas", "formato=pdf")).status).toBe(429)
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 404 })))
    expect((await pedir("riesgos", "formato=pdf")).status).toBe(404)
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("caído") }))
    expect((await pedir("matriculas", "formato=pdf")).status).toBe(503)
  })

  it("403 del backend sigue siendo 403; los demás estados de error pasan a 502 con mensaje claro", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 403 })))
    expect((await pedir("matriculas", "formato=pdf")).status).toBe(403)
    for (const estado of [500, 409, 418]) {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: estado })))
      const r = await pedir("matriculas", "formato=pdf")
      expect(r.status).toBe(502)
      expect(await r.text()).toBe("El servicio no pudo generar el archivo. Intenta nuevamente.")
    }
  })
})

describe("nombre de archivo y títulos", () => {
  it("lee filename* UTF-8 o filename y descarta separadores de ruta", () => {
    expect(nombreDeContentDisposition("attachment; filename=\"reporte-cursos.xlsx\"")).toBe("reporte-cursos.xlsx")
    expect(nombreDeContentDisposition("attachment; filename=\"x.pdf\"; filename*=UTF-8''reporte-matr%C3%ADculas.pdf")).toBe("reporte-matrículas.pdf")
    expect(nombreDeContentDisposition("attachment; filename=\"../a.pdf\"")).toBe(".._a.pdf")
    expect(nombreDeContentDisposition("attachment")).toBeNull()
    expect(nombreDeContentDisposition(null)).toBeNull()
  })
  it("hay 15 títulos de reporte", () => {
    expect(Object.keys(TITULOS_REPORTE)).toHaveLength(15)
    expect(TITULOS_REPORTE.riesgos).toBe("Riesgos")
    // El reporte «Riesgos» filtra por nivel con la clave «estado» (D-421), incluido «sin-calcular».
    for (const nivel of ["alto", "medio", "bajo", "sin-calcular"]) expect(filtrosDeExportacion(new URLSearchParams({ estado: nivel }))).toEqual({ estado: nivel })
    expect(hrefReporte("riesgos", { estado: "alto", programaId: "p1" })).toBe("/reportes/riesgos?estado=alto&programaId=p1")
    expect(TITULOS_REPORTE.postulaciones).toBe("Postulaciones")
  })
})
