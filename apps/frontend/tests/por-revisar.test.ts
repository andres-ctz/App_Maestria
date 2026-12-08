import { describe, expect, it } from "vitest"
import { puedeAcceder } from "@/lib/access"
import { buscarRuta } from "@/lib/modules"
import { agruparPorRevisar, leerTipoPorRevisar, textoSinRendir } from "@/lib/evaluaciones/por-revisar"
import type { EvaluacionPorRevisarApi, MotivoPorRevisar } from "@/lib/evaluaciones/tipos"

const fecha = { iso: "2026-12-01T15:00:00.000Z", texto: "01/12/2026 10:00" }
const item = (evaluacionId: string, matriculaId: string, motivo: MotivoPorRevisar): EvaluacionPorRevisarApi => ({
  evaluacionId,
  matriculaId,
  evaluacion: { id: evaluacionId, titulo: `Evaluación ${evaluacionId}`, cierre: fecha },
  asignatura: { id: "a1", nombre: "Álgebra" },
  curso: { id: "c1", nombre: "Curso 1", estado: "en_curso", estadoEtiqueta: "En curso" },
  sujeto: `Estudiante ${matriculaId}`,
  intentos: 0,
  ultimoEnvio: null,
  pendientes: 0,
  motivo,
}) as EvaluacionPorRevisarApi

describe("bandeja Por revisar", () => {
  it("la ruta está registrada y solo la ve el tutor", () => {
    expect(buscarRuta("/tutor/por-revisar")?.titulo).toBe("Por revisar")
    expect(puedeAcceder("/tutor/por-revisar", "tutor")).toBe(true)
    for (const rol of ["admin", "coordinador"] as const) expect(puedeAcceder("/tutor/por-revisar", rol)).toBe(false)
    expect(puedeAcceder("/tutor/por-revisar", "postulante", { situacion: { tienePostulaciones: true, tieneMatricula: true } })).toBe(false)
  })

  it("el filtro ?tipo= se valida contra una lista cerrada", () => {
    expect(leerTipoPorRevisar("actividades")).toBe("actividades")
    expect(leerTipoPorRevisar("evaluaciones")).toBe("evaluaciones")
    expect(leerTipoPorRevisar("todo")).toBe("todo")
    expect(leerTipoPorRevisar(undefined)).toBe("todo")
    expect(leerTipoPorRevisar("<script>")).toBe("todo")
    expect(leerTipoPorRevisar(["evaluaciones", "actividades"])).toBe("evaluaciones")
    expect(leerTipoPorRevisar("constructor")).toBe("todo")
  })

  it("agrupa los «sin rendir» por evaluación y deja los demás sueltos, en orden", () => {
    const r = agruparPorRevisar([
      item("e1", "m1", "sin-rendir"),
      item("e2", "m2", "abiertas-sin-revisar"),
      item("e1", "m3", "sin-rendir"),
      item("e3", "m4", "sin-rendir"),
      item("e1", "m1", "intento-posterior"),
    ])
    expect(r.map((x) => x.clave)).toEqual(["sin-rendir:e1", "e2:m2", "sin-rendir:e3", "e1:m1"])
    expect(r[0]).toMatchObject({ clase: "sin-rendir", estudiantes: 2 })
    expect(r[2]).toMatchObject({ clase: "sin-rendir", estudiantes: 1 })
    expect(agruparPorRevisar([])).toEqual([])
  })

  it("redacta el conteo en singular y plural", () => {
    expect(textoSinRendir(1)).toBe("1 estudiante sin rendir")
    expect(textoSinRendir(3)).toBe("3 estudiantes sin rendir")
  })
})
