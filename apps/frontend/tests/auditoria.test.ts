import { describe, expect, it } from "vitest"
import { puedeAcceder } from "@/lib/access"
import { buscarRuta } from "@/lib/modules"
import { etiquetaCampo } from "@/lib/auditoria/campos"
import { diferencias, errorAccionCategoria, programaVista, fechaAIso, fechaHoraGuayaquil, filtroDeConsulta, hrefAuditoria, isoAFechaVista, parametrosAuditoria, valorVista, volverSeguro } from "@/lib/auditoria/tipos"

describe("volverSeguro", () => {
  it("acepta la lista con o sin filtros", () => {
    expect(volverSeguro("/auditoria")).toBe("/auditoria")
    expect(volverSeguro("/auditoria?desde=2026-12-01&cursor=abc")).toBe("/auditoria?desde=2026-12-01&cursor=abc")
  })
  it("rechaza rutas ajenas, redirecciones abiertas y valores raros", () => {
    for (const v of ["//evil.example", "https://evil.example/auditoria", "/auditoria//evil.example", "/auditoria/abc", "/auditoriaX", "/usuarios", "/auditoria?x=\\evil", "/auditoria\n", "", undefined, null, 5, "auditoria", "/\\evil.example"]) {
      expect(volverSeguro(v), String(v)).toBe("/auditoria")
    }
  })
  it("toma el primer valor si viene repetido", () => {
    expect(volverSeguro(["/auditoria?a=1", "//x"])).toBe("/auditoria?a=1")
  })
})

describe("fechas de los filtros", () => {
  it("convierte DD/MM/AAAA y AAAA-MM-DD a AAAA-MM-DD", () => {
    expect(fechaAIso("05/12/2026")).toBe("2026-12-05")
    expect(fechaAIso("2026-12-05")).toBe("2026-12-05")
    expect(isoAFechaVista("2026-12-05")).toBe("05/12/2026")
  })
  it("rechaza fechas inexistentes o mal escritas", () => {
    for (const v of ["31/02/2026", "2026-13-01", "5/12/2026", "hoy", ""]) expect(fechaAIso(v), v).toBeNull()
  })
  it("informa fechas inválidas y rangos invertidos", () => {
    expect(filtroDeConsulta({ desde: "32/01/2026" }).errores.desde).toMatch(/DD\/MM\/AAAA/)
    expect(filtroDeConsulta({ desde: "2026-12-05", hasta: "2026-12-01" }).errores.hasta).toBeDefined()
    expect(filtroDeConsulta({ desde: "01/12/2026", hasta: "05/12/2026" })).toEqual({ filtro: { desde: "2026-12-01", hasta: "2026-12-05" }, errores: {} })
  })
  it("formatea una fecha ISO en la zona de Guayaquil", () => {
    expect(fechaHoraGuayaquil("2026-12-06T04:30:00.000Z")).toBe("05/12/2026 23:30")
  })
})

describe("consulta de filtros", () => {
  it("omite los parámetros vacíos y desconocidos", () => {
    const { filtro } = filtroDeConsulta({ desde: "", categoria: "  ", actor: " a@b.example ", origen: "sistema", otro: "x", cursor: "abc_-" })
    expect(parametrosAuditoria(filtro).toString()).toBe("actor=a%40b.example&origen=sistema&cursor=abc_-")
    expect(hrefAuditoria({})).toBe("/auditoria")
  })
  it("descarta identificadores y cursores con caracteres no válidos", () => {
    const r = filtroDeConsulta({ recursoId: "a b", programaId: "../x", cursor: "a|b", origen: "otro" })
    expect(r.filtro).toEqual({})
    expect(Object.keys(r.errores).sort()).toEqual(["origen", "programaId", "recursoId"])
  })
  it("cambiar de cursor conserva los filtros", () => {
    expect(hrefAuditoria({ recurso: "usuario", cursor: "viejo" }, "nuevo")).toBe("/auditoria?recurso=usuario&cursor=nuevo")
    expect(hrefAuditoria({ recurso: "usuario", cursor: "viejo" }, "")).toBe("/auditoria?recurso=usuario")
  })
})

describe("tabla de diferencias", () => {
  it("separa campos cambiados e iguales, con campos que solo existen en un lado", () => {
    const f = diferencias({ nombre: "A", cupo: 10, activo: true }, { nombre: "B", cupo: 10, nuevo: "x" })
    const por = Object.fromEntries(f.map((x) => [x.campo, x]))
    expect(por.nombre.cambio).toBe(true)
    expect(por.cupo.cambio).toBe(false)
    expect(por.activo.cambio).toBe(true)
    expect(por.activo.nuevo).toEqual({ tipo: "texto", texto: "—" })
    expect(por.nuevo.cambio).toBe(true)
  })
  it("compara objetos anidados sin importar el orden de las claves y los muestra como JSON", () => {
    const f = diferencias({ x: { a: 1, b: 2 } }, { x: { b: 2, a: 1 } })
    expect(f[0].cambio).toBe(false)
    expect(f[0].anterior.tipo).toBe("json")
    expect(diferencias({ x: [1] }, { x: [1, 2] })[0].cambio).toBe(true)
  })
  it("anterior nulo (alta): todos los campos son nuevos; ambos nulos: sin filas", () => {
    expect(diferencias(null, { a: 1 })[0]).toMatchObject({ campo: "a", cambio: true })
    expect(diferencias(null, null)).toEqual([])
  })
  it("un valor que no es objeto va en una fila «Valor»", () => {
    expect(diferencias("a", "b")).toHaveLength(1)
    expect(diferencias("a", "b")[0].campo).toBe("Valor")
  })
  it("muestra fechas ISO como DD/MM/AAAA HH:mm de Guayaquil, también dentro de objetos", () => {
    expect(valorVista("2026-12-06T04:30:00.000Z")).toEqual({ tipo: "texto", texto: "05/12/2026 23:30" })
    expect(valorVista("2026-12-05")).toEqual({ tipo: "texto", texto: "05/12/2026" })
    expect(valorVista({ f: "2026-12-06T04:30:00.000Z" }).texto).toContain("05/12/2026 23:30")
    expect(valorVista(true).texto).toBe("Sí")
  })
})

describe("registro de rutas de auditoría", () => {
  it("el detalle está registrado y es solo de administración y coordinación", () => {
    expect(buscarRuta("/auditoria/abc123")?.estado).toBe("implementada")
    expect(buscarRuta("/auditoria/a/b")).toBeUndefined()
    expect(puedeAcceder("/auditoria/abc123", "admin")).toBe(true)
    expect(puedeAcceder("/auditoria/abc123", "coordinador")).toBe(true)
    expect(puedeAcceder("/auditoria", "tutor")).toBe(false)
    expect(puedeAcceder("/auditoria/abc123", "postulante")).toBe(false)
  })
})

describe("etiquetaCampo", () => {
  it("usa el diccionario y convierte el resto a texto legible", () => {
    expect(etiquetaCampo("fechaInicio")).toBe("Fecha de inicio")
    expect(etiquetaCampo("titulo")).toBe("Título")
    expect(etiquetaCampo("toString")).toBe("To string")
    expect(etiquetaCampo("monto_total")).toBe("Monto total")
    expect(etiquetaCampo("campoNuevoRaro")).toBe("Campo nuevo raro")
  })
})

describe("programaVista", () => {
  it("distingue programa, eliminado y ninguno", () => {
    expect(programaVista(null)).toEqual({ tipo: "ninguno" })
    expect(programaVista({ id: "p1", codigo: "MAE", nombre: "Maestría" })).toEqual({ tipo: "texto", texto: "MAE · Maestría" })
    expect(programaVista({ id: "p1", codigo: null, nombre: null })).toEqual({ tipo: "eliminado", id: "p1" })
  })
})

describe("errorAccionCategoria", () => {
  const cat = { categorias: [], recursos: [], acciones: [{ clave: "a.x", etiqueta: "X", categoria: "c1" }] }
  it("detecta una acción de otra categoría", () => {
    expect(errorAccionCategoria({ accion: "a.x", categoria: "c2" }, cat)).toMatch(/no pertenece/)
    expect(errorAccionCategoria({ accion: "a.x", categoria: "c1" }, cat)).toBeNull()
    expect(errorAccionCategoria({ accion: "a.x" }, cat)).toBeNull()
  })
})
