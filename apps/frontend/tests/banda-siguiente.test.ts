import { describe, expect, it } from "vitest"
import { plazoEnDias, siguienteEstudiante, siguienteGestion, siguientePostulante, siguienteTutor } from "@/components/siguiente/logica"

const ahora = new Date("2026-12-09T15:00:00-05:00")

describe("banda «Lo siguiente»", () => {
  it("gestión: sin nada pendiente no hay banda", () => {
    expect(siguienteGestion({ postulacionesEnProceso: 0, entregasPorRevisar: 3, compromisosVencidos: 0 })).toBeNull()
  })
  it("gestión: prioriza postulaciones y el título incluye «Lo siguiente»", () => {
    const d = siguienteGestion({ postulacionesEnProceso: 2, entregasPorRevisar: 0, compromisosVencidos: 4 })
    expect(d?.tarea.startsWith("Lo siguiente:")).toBe(true)
    expect(d?.plazo).toBeNull()
    expect(d?.accion.href).toBe("/postulaciones")
  })
  it("gestión: la cifra es el plazo al cierre más próximo, sin contar los vencidos", () => {
    const r = { postulacionesEnProceso: 2, entregasPorRevisar: 0, compromisosVencidos: 0 }
    const d = siguienteGestion(r, ["2026-12-30T12:00:00-05:00", "2026-12-12T12:00:00-05:00", "2026-12-01T12:00:00-05:00", null], ahora)
    expect(d?.plazo).toEqual({ valor: "3", unidad: "días para el cierre" })
  })
  it("estudiante: salta lo ya entregado y prioriza lo pendiente; si todo está entregado, no hay banda", () => {
    const f = (iso: string) => ({ iso, texto: "x" })
    const act = (id: string, estado: string, iso: string) => ({ id, titulo: id, disponibilidad: "abierta", estado, fechaVencimiento: f(iso) })
    const cursos = (acts: unknown[]) => [{ asignaturas: [{ nombre: "A", actividades: acts }], nombre: "C" }] as never
    const d = siguienteEstudiante(cursos([act("t2", "entregada", "2026-12-10T12:00:00-05:00"), act("final", "pendiente", "2026-12-20T12:00:00-05:00")]), ahora)
    expect(d?.tarea).toContain("final")
    expect(siguienteEstudiante(cursos([act("t2", "entregada", "2026-12-10T12:00:00-05:00")]), ahora)).toBeNull()
  })
  it("tutor: compromisos vencidos antes que riesgo alto", () => {
    const d = siguienteTutor([{ riesgo: { nivel: "alto" }, conteos: { compromisosVencidos: 1 } }])
    expect(d?.plazo?.unidad).toBe("compromiso vencido")
    expect(siguienteTutor([{ riesgo: { nivel: "bajo" }, conteos: { compromisosVencidos: 0 } }])).toBeNull()
  })
  it("postulante: la corrección pedida con los días al cierre", () => {
    const d = siguientePostulante(
      [{ id: "p1", estado: "pendiente_correccion", convocatoria: { id: "c", nombre: "Convocatoria X", estado: "abierta", aperturaPostulaciones: null, cierrePostulaciones: "2026-12-22T12:00:00-05:00", programa: { id: "g", codigo: "A", nombre: "B" } } }],
      ahora,
    )
    expect(d?.plazo).toEqual({ valor: "13", unidad: "días para el cierre" })
    expect(d?.accion.href).toBe("/postulante/postulaciones?p=p1")
    expect(siguientePostulante([], ahora)).toBeNull()
  })
  it("plazos: hoy, un día y retraso", () => {
    expect(plazoEnDias(0).valor).toBe("Hoy")
    expect(plazoEnDias(1)).toEqual({ valor: "1", unidad: "día" })
    expect(plazoEnDias(-2).unidad).toBe("días de retraso")
  })
})
