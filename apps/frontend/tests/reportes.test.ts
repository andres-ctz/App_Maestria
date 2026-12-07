import { describe, expect, it } from "vitest"
import { puedeAcceder } from "@/lib/access"
import { buscarRuta } from "@/lib/modules"
import {
  agruparReportes, filtrosDeConsulta, hrefReporte, paginaDeConsulta, parametrosReporte, textoAlcance, textoCelda, textoResultados, totalPaginas, vecinas,
  type DefinicionReporteApi, type FiltroDefinicionApi,
} from "@/lib/reportes/tipos"

const filtrosDef: FiltroDefinicionApi[] = [
  { clave: "programaId", etiqueta: "Programa", tipo: "programa" },
  { clave: "estado", etiqueta: "Estado", tipo: "estado", opciones: [{ valor: "abierta", etiqueta: "Abierta" }] },
  { clave: "desde", etiqueta: "Desde", tipo: "fecha" },
  { clave: "hasta", etiqueta: "Hasta", tipo: "fecha" },
  { clave: "incluirRetiradas", etiqueta: "Incluir retiradas", tipo: "booleano" },
]

describe("filtros de reportes", () => {
  it("omite vacíos y parámetros desconocidos", () => {
    const { filtros, errores } = filtrosDeConsulta({ programaId: "", estado: " abierta ", intruso: "x", pagina: "2" }, filtrosDef)
    expect(filtros).toEqual({ estado: "abierta" })
    expect(errores).toEqual({})
  })
  it("convierte fechas DD/MM/AAAA a ISO y señala las inválidas y el rango", () => {
    expect(filtrosDeConsulta({ desde: "01/12/2026" }, filtrosDef).filtros.desde).toBe("2026-12-01")
    expect(filtrosDeConsulta({ desde: "31/02/2026" }, filtrosDef).errores.desde).toMatch(/DD\/MM\/AAAA/)
    expect(filtrosDeConsulta({ desde: "2026-12-10", hasta: "2026-12-01" }, filtrosDef).errores.hasta).toMatch(/anterior/)
  })
  it("rechaza estados fuera de la lista, identificadores raros y booleanos inválidos", () => {
    expect(filtrosDeConsulta({ estado: "otra" }, filtrosDef).errores.estado).toBeDefined()
    expect(filtrosDeConsulta({ programaId: "a b/c" }, filtrosDef).errores.programaId).toBeDefined()
    expect(filtrosDeConsulta({ incluirRetiradas: "true" }, filtrosDef).filtros.incluirRetiradas).toBe("true")
    expect(filtrosDeConsulta({ incluirRetiradas: "quizá" }, filtrosDef).errores.incluirRetiradas).toBeDefined()
  })
})

describe("consulta y paginación", () => {
  it("construye la query sin vacíos ni página 1", () => {
    expect(parametrosReporte({ programaId: "p1", estado: "" }, 1).toString()).toBe("programaId=p1")
    expect(parametrosReporte({ programaId: "p1" }, 3).toString()).toBe("programaId=p1&pagina=3")
    expect(hrefReporte("matriculas", {})).toBe("/reportes/matriculas")
    expect(hrefReporte("matriculas", { estado: "vigente" }, 2)).toBe("/reportes/matriculas?estado=vigente&pagina=2")
  })
  it("normaliza la página", () => {
    expect(paginaDeConsulta("4")).toBe(4)
    for (const v of [undefined, "", "0", "-1", "x", "1.5"]) expect(paginaDeConsulta(v)).toBe(1)
  })
  it("calcula páginas y vecinas", () => {
    expect(totalPaginas(0, 50)).toBe(1)
    expect(totalPaginas(101, 50)).toBe(3)
    expect(vecinas(1, 101, 50)).toEqual({ anterior: null, siguiente: 2 })
    expect(vecinas(3, 101, 50)).toEqual({ anterior: 2, siguiente: null })
  })
  it("textos de resultados y alcance", () => {
    expect(textoResultados(1)).toBe("1 resultado")
    expect(textoResultados(2)).toBe("2 resultados")
    expect(textoAlcance({ tipo: "institucional" })).toMatch(/institución/)
    expect(textoAlcance({ tipo: "programas", programas: [{ id: "1", codigo: "MAE", nombre: "Maestría" }] })).toMatch(/MAE/)
    expect(textoAlcance({ tipo: "asignaciones" })).toMatch(/asignación/)
  })
})

describe("formato de celdas", () => {
  it("formatea por tipo", () => {
    expect(textoCelda(null, "texto")).toBe("—")
    expect(textoCelda("Abierta", "estado")).toBe("Abierta")
    expect(textoCelda(12, "entero")).toBe("12")
    expect(textoCelda(85.5, "nota")).toBe("85,50")
    expect(textoCelda({ iso: "2026-12-01", texto: "01/12/2026" }, "fecha")).toBe("01/12/2026")
    expect(textoCelda({ iso: "2026-12-01T15:30:00.000Z", texto: "01/12/2026", local: "01/12/2026 10:30" }, "fechaHora")).toBe("01/12/2026 10:30")
    expect(textoCelda({ iso: "2026-12-01T15:30:00.000Z", texto: "01/12/2026" }, "fechaHora")).toBe("01/12/2026 10:30")
  })
})

describe("índice de reportes", () => {
  it("agrupa por grupo y omite los vacíos", () => {
    const d = (tipo: string, grupo: DefinicionReporteApi["grupo"]) => ({ tipo, grupo }) as DefinicionReporteApi
    const g = agruparReportes([d("a", "academico"), d("b", "admision"), d("c", "academico")])
    expect(g.map((x) => [x.clave, x.reportes.map((r) => r.tipo)])).toEqual([["admision", ["b"]], ["academico", ["a", "c"]]])
  })
})

describe("rutas de reportes", () => {
  it("registra la lista y el detalle", () => {
    expect(buscarRuta("/reportes")?.estado).toBe("implementada")
    expect(buscarRuta("/reportes/matriculas")?.estado).toBe("implementada")
    expect(buscarRuta("/reportes/a/b")).toBeUndefined()
    expect(buscarRuta("/reportes/../x")).toBeUndefined()
  })
  it("permite el detalle a gestión y tutor, no al postulante", () => {
    for (const rol of ["admin", "coordinador", "tutor"] as const) expect(puedeAcceder("/reportes/matriculas", rol)).toBe(true)
    expect(puedeAcceder("/reportes/matriculas", "postulante", { situacion: { tieneMatricula: true, tienePostulaciones: false } })).toBe(false)
  })
  it("la lista es del postulante solo con matrícula", () => {
    expect(puedeAcceder("/reportes", "postulante", { situacion: { tieneMatricula: false, tienePostulaciones: true } })).toBe(false)
    expect(puedeAcceder("/reportes", "postulante", { situacion: { tieneMatricula: true, tienePostulaciones: false } })).toBe(true)
  })
})
