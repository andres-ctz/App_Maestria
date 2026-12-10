import { describe, expect, it } from "vitest"
import { etiquetaId, pareceId } from "@/lib/migas"

const ID = "cmxf59kof0001abcd2345wxyz"
const ID2 = "cmxf59kog0002abcd2345wxyz"

describe("pareceId", () => {
  it("reconoce cuid y UUID", () => {
    expect(pareceId(ID)).toBe(true)
    expect(pareceId("3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5b")).toBe(true)
  })
  it("no confunde palabras de ruta", () => {
    for (const p of ["tutor", "estudiantes", "intentos", "actividades", "configuracion", "documentos-pendientes", "banco"]) expect(pareceId(p)).toBe(false)
  })
})

describe("etiquetaId", () => {
  it("devuelve undefined para palabras", () => {
    expect(etiquetaId(["tutor", "estudiantes"], 1)).toBeUndefined()
  })
  it("tutor/actividades/[asignatura]/[actividad]", () => {
    const s = ["tutor", "actividades", ID, ID2]
    expect(etiquetaId(s, 2)).toBe("Asignatura")
    expect(etiquetaId(s, 3)).toBe("Actividad")
  })
  it("tutor/estudiantes/[matricula]", () => {
    expect(etiquetaId(["tutor", "estudiantes", ID], 2)).toBe("Estudiante")
  })
  it("estudiante/evaluaciones/[id]/intentos/[id]", () => {
    const s = ["estudiante", "evaluaciones", ID, "intentos", ID2]
    expect(etiquetaId(s, 2)).toBe("Evaluación")
    expect(etiquetaId(s, 4)).toBe("Intento")
  })
  it("tutor/evaluaciones/[asignatura]/[evaluacion]/intentos/[intento]", () => {
    const s = ["tutor", "evaluaciones", ID, ID2, "intentos", ID]
    expect(etiquetaId(s, 2)).toBe("Asignatura")
    expect(etiquetaId(s, 3)).toBe("Evaluación")
    expect(etiquetaId(s, 5)).toBe("Intento")
  })
  it("usa «Detalle» si no hay padre conocido", () => {
    expect(etiquetaId(["raro", ID], 1)).toBe("Detalle")
  })
})
