import { describe, expect, it } from "vitest"
import { AVISO_PROVISIONAL, TEXTO_ESTADO_CELDA, TEXTO_MOTIVO_SIN_NOTA, aVistaCalculo, enlaceElemento, mostrarCondicionesCierre, textoAvisoCalculo, textoNota } from "@/lib/calificaciones/tipos"

const crudo = {
  asignatura: { id: "a1", nombre: "Estadística", cursoId: "c1", curso: "Curso", estadoCurso: "en-curso" },
  provisional: true,
  notaMinima: 70,
  planCompleto: true,
  elementos: [
    { ponderacionId: "p1", tipo: "actividad", id: "x1", titulo: "Taller", categoria: "Tareas", puntos: "40.00", calificacionesPublicadas: true },
    { ponderacionId: "p2", tipo: "evaluacion", id: "e1", titulo: "Examen", categoria: "Pruebas", puntos: "60.00", calificacionesPublicadas: false },
  ],
  estudiantes: [
    {
      matriculaId: "m1",
      estadoMatricula: "vigente",
      estudiante: { nombres: "Ana", apellidos: "Mora", correo: "ana@x.example" },
      elementos: [
        { ponderacionId: "p1", estado: "calificada", nota: "80.5", aporte: "32.2000" },
        { ponderacionId: "p2", estado: "sin-publicar", nota: null, aporte: null },
      ],
      sumaAportes: "32.2000",
      notaProvisional: null,
      motivoSinNota: "pendientes",
      aprobado: null,
    },
  ],
  precondiciones: { puedeCerrar: false, motivos: [{ codigo: "por-revisar", texto: "Hay entregas por revisar", cantidad: 2, elementos: [{ tipo: "actividad", id: "x1", titulo: "Taller" }] }] },
}

describe("cálculo provisional (módulo 12, fase C)", () => {
  it("formatea notas con 2 decimales y coma", () => {
    expect(textoNota("84.4")).toBe("84,40")
    expect(textoNota("84.4000")).toBe("84,40")
    expect(textoNota("70")).toBe("70,00")
    expect(textoNota(null)).toBe("—")
    expect(textoNota("abc")).toBe("—")
  })

  it("redondea las centésimas con la mitad hacia arriba exacta, sobre los dígitos del texto", () => {
    expect(textoNota("1.0050")).toBe("1,01")
    expect(textoNota("1.005")).toBe("1,01")
    expect(textoNota("1.0049")).toBe("1,00")
    expect(textoNota("84.3849")).toBe("84,38")
    expect(textoNota("84.3850")).toBe("84,39")
    expect(textoNota("69.9950")).toBe("70,00")
    expect(textoNota("99.995")).toBe("100,00")
    expect(textoNota("0.004")).toBe("0,00")
    expect(textoNota("-1.005")).toBe("-1,01")
  })

  it("el aviso y las condiciones dependen del cierre vigente (I1)", () => {
    const vigente = (estado: "cerrado" | "publicado" | "reabierto") => ({ id: "c1", numero: 2, estado, cerradoEn: null, cerradoPor: null, permisos: { reabrir: true } })
    expect(textoAvisoCalculo(null)).toBe(AVISO_PROVISIONAL)
    expect(textoAvisoCalculo(vigente("reabierto"))).toBe(AVISO_PROVISIONAL)
    expect(textoAvisoCalculo(vigente("cerrado"))).toBe("Versión 2 cerrada; la tabla muestra el cálculo actual")
    expect(textoAvisoCalculo(vigente("publicado"))).toBe("Versión 2 publicada; la tabla muestra el cálculo actual")
    expect(mostrarCondicionesCierre(null)).toBe(true)
    expect(mostrarCondicionesCierre(vigente("reabierto"))).toBe(true)
    expect(mostrarCondicionesCierre(vigente("cerrado"))).toBe(false)
    expect(mostrarCondicionesCierre(vigente("publicado"))).toBe(false)
  })

  it("adapta la vista y conserva el orden de las columnas de `elementos`", () => {
    const v = aVistaCalculo(crudo)
    expect(v.elementos.map((e) => e.ponderacionId)).toEqual(["p1", "p2"])
    expect(v.estudiantes[0].elementos.map((c) => c.ponderacionId)).toEqual(["p1", "p2"])
    expect(v.estudiantes[0].nombres).toBe("Ana")
    expect(v.notaMinima).toBe(70)
    expect(v.precondiciones.motivos[0].cantidad).toBe(2)
  })

  it("tolera nulos y datos ausentes", () => {
    for (const x of [null, undefined, 5, {}, { estudiantes: [null, { elementos: [null] }], precondiciones: null }]) {
      const v = aVistaCalculo(x)
      expect(v.notaMinima).toBe(70)
      expect(v.precondiciones.puedeCerrar).toBe(false)
      expect(Array.isArray(v.estudiantes)).toBe(true)
    }
    const v = aVistaCalculo({ estudiantes: [{ elementos: [{ estado: "raro", nota: 5 }], aprobado: "si" }] })
    expect(v.estudiantes[0].elementos[0].estado).toBe("sin-calificar")
    expect(v.estudiantes[0].aprobado).toBeNull()
  })

  it("explica motivoSinNota y los estados de cada celda", () => {
    expect(TEXTO_MOTIVO_SIN_NOTA["plan-incompleto"]).toMatch(/plan de calificación/)
    expect(TEXTO_MOTIVO_SIN_NOTA.pendientes).toMatch(/faltan calificaciones/)
    expect(TEXTO_ESTADO_CELDA["sin-calificar"]).toBe("Sin calificar")
    expect(TEXTO_ESTADO_CELDA["sin-publicar"]).toBe("Sin publicar")
  })

  it("enlaza los elementos según el rol", () => {
    const a = { id: "a 1", cursoId: "c1" }
    expect(enlaceElemento("tutor", a, { tipo: "actividad", id: "x1" })).toBe("/tutor/actividades/a%201/x1")
    expect(enlaceElemento("tutor", a, { tipo: "evaluacion", id: "e1" })).toBe("/tutor/evaluaciones/a%201/e1")
    expect(enlaceElemento("admin", a, { tipo: "actividad", id: "x1" })).toBe("/cursos/c1/actividades/x1")
    expect(enlaceElemento("admin", a, { tipo: "evaluacion", id: "e1" })).toBe("/cursos/c1/evaluaciones/e1")
  })
})
