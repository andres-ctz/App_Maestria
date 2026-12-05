import { describe, expect, it } from "vitest"
import { SIN_DATO, textoConteo, textoNota2, textoTasa } from "@/lib/evaluaciones/estadisticas"
import { elementosDeFilas, elementosPorOrden, etiquetaGrupoIntento, filaDeGrupoNuevo, filasIniciales, revisarGrupoNuevo, textoSalen, type DatosGrupoNuevo } from "@/lib/evaluaciones/grupos"
import { aEstadisticasEvaluacion, aEvaluacionTutor, aIntentoDetalleTutor, validarElementosEvaluacion, type EstadisticasEvaluacionApi, type EvaluacionTutorApi, type GrupoDeEvaluacionApi, type IntentoDetalleTutorApi, type PreguntaDeEvaluacionApi } from "@/lib/evaluaciones/tipos"

const fija = (id: string, orden: number): PreguntaDeEvaluacionApi =>
  ({ id: `f${id}`, orden, preguntaId: `p${id}`, tipo: "seleccion_unica", puntos: 2, obligatoria: false, version: 1, versionActualDelBanco: 1, desactualizada: false, archivada: false, enunciado: `Pregunta ${id}`, opciones: [], adjuntos: null, respuestaModelo: null })
const grupo = (orden: number, ids: string[], nombre: string | null = null): GrupoDeEvaluacionApi => ({
  id: `g${orden}`,
  orden,
  nombre,
  tema: { id: "t1", nombre: "Tema 1" },
  cantidad: 2,
  puntos: 3,
  obligatoria: false,
  preguntas: ids.map((i) => ({ ...fija(i, 0), id: `gf${i}` })),
})
const datos = (over: Partial<DatosGrupoNuevo> = {}): DatosGrupoNuevo => ({ origen: "tema", temaId: "t1", disponiblesDelTema: 4, seleccion: [], cantidad: "2", puntos: "3", nombre: "", ...over })

describe("formulario del grupo al azar", () => {
  it("rechaza un grupo por tema cuyas preguntas ya están en la evaluación", () => {
    const p = revisarGrupoNuevo(datos({ ocupadasDelTema: 2 }))
    expect(p[0]?.campo).toBe("origen")
    expect(p[0]?.mensaje).toBe("2 preguntas de este tema ya están en la evaluación: quítalas o elige las preguntas a mano.")
    expect(revisarGrupoNuevo(datos({ ocupadasDelTema: 1 }))[0]?.mensaje).toMatch(/^1 pregunta de este tema ya está/)
    expect(revisarGrupoNuevo(datos({ ocupadasDelTema: 0 }))).toEqual([])
    expect(revisarGrupoNuevo(datos({ origen: "preguntas", seleccion: ["a", "b"], ocupadasDelTema: 3 }))).toEqual([])
  })
  it("acepta un grupo válido", () => expect(revisarGrupoNuevo(datos())).toEqual([]))
  it("rechaza una cantidad mayor que las preguntas del grupo", () => {
    const p = revisarGrupoNuevo(datos({ cantidad: "5" }))
    expect(p[0]?.campo).toBe("cantidad")
    expect(p[0]?.mensaje).toMatch(/4 preguntas/)
  })
  it("rechaza cantidad 0, vacía o no entera", () => {
    for (const c of ["0", "", "1,5", "-1"]) expect(revisarGrupoNuevo(datos({ cantidad: c })).map((x) => x.campo)).toContain("cantidad")
  })
  it("pide origen y valida puntos y nombre; el primer problema es el del origen", () => {
    const p = revisarGrupoNuevo(datos({ temaId: "", puntos: "0", nombre: "x".repeat(101) }))
    expect(p.map((x) => x.campo)).toEqual(["origen", "puntos", "nombre"])
  })
  it("con preguntas elegidas cuenta la selección", () => {
    expect(revisarGrupoNuevo(datos({ origen: "preguntas", seleccion: [] }))[0]?.campo).toBe("origen")
    expect(revisarGrupoNuevo(datos({ origen: "preguntas", seleccion: ["a", "b"], cantidad: "3" }))[0]?.mensaje).toMatch(/2 preguntas/)
    expect(revisarGrupoNuevo(datos({ origen: "preguntas", seleccion: ["a", "b"], cantidad: "2" }))).toEqual([])
  })
  it("el cuerpo enviado usa `elementos` con el grupo por tema (solo temaId) o por preguntas", () => {
    const porTema = filaDeGrupoNuevo(datos({ nombre: " Mi grupo " }), "Tema 1")
    const porLista = filaDeGrupoNuevo(datos({ origen: "preguntas", seleccion: ["a", "b"], cantidad: "1", puntos: "2,5" }), null)
    const r = elementosDeFilas([{ k: "pregunta", uid: 1, preguntaId: "p1", enunciado: "x", tipo: "seleccion_unica", puntos: "1", obligatoria: true }, porTema, porLista])
    expect(r).toEqual({
      ok: true,
      elementos: [
        { tipo: "pregunta", preguntaId: "p1", puntos: 1, obligatoria: true },
        { tipo: "grupo", nombre: "Mi grupo", temaId: "t1", cantidad: 2, puntos: 3, obligatoria: false },
        { tipo: "grupo", preguntaIds: ["a", "b"], cantidad: 1, puntos: 2.5, obligatoria: false },
      ],
    })
    expect(r.ok && validarElementosEvaluacion(r.elementos, false)).toBeNull()
  })
  it("no genera cuerpo con cantidad mayor que el grupo", () => {
    const f = { ...filaDeGrupoNuevo(datos(), "T"), cantidad: "9" }
    expect(elementosDeFilas([f]).ok).toBe(false)
  })
})

describe("validarElementosEvaluacion", () => {
  const g = { tipo: "grupo" as const, preguntaIds: ["a", "b"], cantidad: 2, puntos: 1, obligatoria: false }
  it("rechaza cantidad 0, mayor que la lista y grupos sin origen", () => {
    expect(validarElementosEvaluacion([{ ...g, cantidad: 0 }], false)).toMatch(/1 a 100/)
    expect(validarElementosEvaluacion([{ ...g, cantidad: 3 }], false)).toMatch(/más preguntas/)
    expect(validarElementosEvaluacion([{ tipo: "grupo", cantidad: 1, puntos: 1, obligatoria: false }], false)).toMatch(/tema/)
  })
  it("no repite preguntas entre fijas y grupos y limita lo que ve el estudiante", () => {
    expect(validarElementosEvaluacion([{ tipo: "pregunta", preguntaId: "a", puntos: 1, obligatoria: false }, g], false)).toMatch(/dos veces/)
    expect(validarElementosEvaluacion([{ ...g, preguntaIds: undefined, temaId: "t1", cantidad: 100 }, { tipo: "pregunta", preguntaId: "z", puntos: 1, obligatoria: false }], false)).toMatch(/100/)
  })
  it("acepta fijas más un grupo solo por tema", () => {
    const porTema = { tipo: "grupo" as const, temaId: "t1", cantidad: 5, puntos: 1, obligatoria: false }
    expect(validarElementosEvaluacion([{ tipo: "pregunta", preguntaId: "a", puntos: 1, obligatoria: false }, porTema], false)).toBeNull()
    expect(validarElementosEvaluacion([{ tipo: "pregunta", preguntaId: "a", puntos: 1, obligatoria: false }, { ...porTema, cantidad: 100 }], false)).toMatch(/100/)
  })
  it("exige motivo cuando corresponde", () => {
    expect(validarElementosEvaluacion([g], true)).toMatch(/motivo/i)
    expect(validarElementosEvaluacion([g], true, "Ajuste de grupos")).toBeNull()
  })
})

describe("mezcla de fijas y grupos por orden", () => {
  it("respeta la posición compartida", () => {
    const m = elementosPorOrden([fija("1", 1), fija("3", 3)], [grupo(2, ["a", "b", "c"])])
    expect(m.map((x) => `${x.tipo}${x.orden}`)).toEqual(["pregunta1", "grupo2", "pregunta3"])
  })
  it("las filas iniciales siguen ese orden y reenvían la lista del grupo", () => {
    const filas = filasIniciales({ preguntas: [fija("1", 1)], grupos: [grupo(2, ["a", "b", "c"], "Casos")] })
    expect(filas.map((f) => f.k)).toEqual(["pregunta", "grupo"])
    const r = elementosDeFilas(filas)
    expect(r.ok && r.elementos[1]).toMatchObject({ tipo: "grupo", nombre: "Casos", temaId: "t1", preguntaIds: ["pa", "pb", "pc"], cantidad: 2 })
  })
  it("textos del grupo", () => {
    expect(textoSalen(2, 8, 3)).toBe("Salen 2 de 8 · 3 pts c/u")
    expect(etiquetaGrupoIntento({ nombre: null, orden: 2 })).toBe("Al azar · Grupo 2")
    expect(etiquetaGrupoIntento({ nombre: "Casos", orden: 2 })).toBe("Al azar · Casos")
  })
})

describe("adaptadores defensivos", () => {
  it("la evaluación sin grupos devuelve lista vacía y los grupos sin datos se completan", () => {
    const e = aEvaluacionTutor({ preguntas: null, grupos: undefined } as unknown as EvaluacionTutorApi)
    expect(e.grupos).toEqual([])
    const g = aEvaluacionTutor({ grupos: [{ id: "g", orden: 1, cantidad: 1, puntos: 1, preguntas: null }] } as unknown as EvaluacionTutorApi).grupos[0]!
    expect(g).toMatchObject({ nombre: null, tema: null, obligatoria: false, preguntas: [] })
  })
  it("la pregunta del intento sin grupo es nula", () => {
    const r = aIntentoDetalleTutor({ intento: { preguntas: [{ id: "x" }, { id: "y", grupo: { id: "g", nombre: null, orden: 1 } }] } } as unknown as { intento: IntentoDetalleTutorApi })
    expect(r.intento.preguntas.map((p) => p.grupo)).toEqual([null, { id: "g", nombre: null, orden: 1 }])
  })
  it("las estadísticas vacías o nulas no rompen y quedan provisionales", () => {
    const e = aEstadisticasEvaluacion({ evaluacion: {}, resumen: null, preguntas: null, masErrores: undefined } as unknown as EstadisticasEvaluacionApi)
    expect(e.resumen).toMatchObject({ promedio: null, notaMaxima: null, calificadas: 0, provisional: true, notaMinimaAprobacion: 70 })
    expect(e.preguntas).toEqual([])
    expect(e.masErrores).toEqual([])
    expect(e.masAciertos).toEqual([])
  })
  it("conserva las tasas nulas de una pregunta sin presentar", () => {
    const e = aEstadisticasEvaluacion({ resumen: {}, preguntas: [{ preguntaId: "p", presentada: 0, tasaAcierto: null, tasaError: null, grupo: null }] } as unknown as EstadisticasEvaluacionApi)
    expect(e.preguntas[0]).toMatchObject({ presentada: 0, tasaAcierto: null, puntosMedios: null, origen: "fija" })
  })
})

describe("formato de estadísticas", () => {
  it("notas con 2 decimales y «—» sin datos", () => {
    expect(textoNota2(84.5)).toBe("84,50")
    expect(textoNota2(70)).toBe("70,00")
    expect(textoNota2(null)).toBe(SIN_DATO)
    expect(textoNota2(undefined)).toBe("—")
  })
  it("tasas en porcentaje", () => {
    expect(textoTasa(0.75)).toBe("75 %")
    expect(textoTasa(0)).toBe("0 %")
    expect(textoTasa(0.3333)).toBe("33 %")
    expect(textoTasa(null)).toBe("—")
  })
  it("conteos", () => {
    expect(textoConteo({ correctas: 3, presentada: 4 })).toBe("3 de 4")
    expect(textoConteo({ correctas: 0, presentada: 0 })).toBe("—")
  })
})
