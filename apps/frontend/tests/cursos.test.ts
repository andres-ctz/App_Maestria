import { describe, expect, it } from "vitest"
import {
  SIN_MODULO,
  aDetalleTutor,
  alcanceAsignacion,
  esVigente,
  etiquetaEstadoAsignacion,
  etiquetaEstadoCurso,
  fechaInstante,
  yaCubiertoPorCursoCompleto,
  type AsignacionTutorApi,
  mensajeErrorCurso,
  permisosEstructura,
  rangoFechasCurso,
} from "@/lib/cursos/tipos"

describe("cursos (§9)", () => {
  it("la edición de la estructura sigue D-080", () => {
    expect(permisosEstructura("libre")).toEqual({ crear: true, editar: true, quitarOMover: true })
    expect(permisosEstructura("parcial")).toEqual({ crear: true, editar: true, quitarOMover: false })
    expect(permisosEstructura("lectura")).toEqual({ crear: false, editar: false, quitarOMover: false })
  })

  it("traduce los códigos de error y deja pasar el mensaje del backend si no los conoce", () => {
    for (const codigo of ["estructura-solo-lectura", "estructura-bloqueada", "modulo-con-asignaturas", "nombre-duplicado", "modulo-invalido", "no-encontrado"]) {
      expect(mensajeErrorCurso(codigo, "x"), codigo).not.toBe("x")
    }
    expect(mensajeErrorCurso("otro", "mensaje del servidor")).toBe("mensaje del servidor")
  })

  it("muestra fechas DD/MM/AAAA y las etiquetas de estado", () => {
    expect(rangoFechasCurso("2027-03-01", "2027-06-30")).toBe("01/03/2027 – 30/06/2027")
    expect(rangoFechasCurso(null, null)).toBe("Sin definir")
    expect(etiquetaEstadoCurso.en_preparacion).toBe("En preparación")
    expect(SIN_MODULO).not.toMatch(/^c[a-z0-9]{20,}$/)
  })

  it("traduce los códigos de error de las asignaciones de tutores, incluido asignatura-con-tutores", () => {
    const codigos = ["asignatura-con-tutores", "asignatura-invalida", "motivo-obligatorio", "curso-no-admite-asignaciones", "sin-rol-tutor", "cuenta-inactiva", "ya-asignado", "cambio-no-permitido", "estado-cambiado", "mismo-tutor"]
    for (const codigo of codigos) expect(mensajeErrorCurso(codigo, "x"), codigo).not.toBe("x")
  })

  it("etiquetas, fechas y alcance de las asignaciones", () => {
    expect(etiquetaEstadoAsignacion).toEqual({ activa: "Activa", suspendida: "Suspendida", finalizada: "Finalizada" })
    // 02/12/2026 03:00 UTC = 01/12/2026 22:00 en Guayaquil (UTC-5).
    expect(fechaInstante("2026-12-02T03:00:00.000Z")).toBe("01/12/2026")
    expect(fechaInstante("2026-12-02T15:00:00.000Z")).toBe("02/12/2026")
    expect(alcanceAsignacion({ asignatura: null })).toBe("Curso completo")
    expect(alcanceAsignacion({ asignatura: { id: "a", nombre: "Álgebra" } })).toBe("Asignatura: Álgebra")
    expect(esVigente({ estado: "suspendida" })).toBe(true)
    expect(esVigente({ estado: "finalizada" })).toBe(false)
  })

  it("avisa de que una asignatura ya está cubierta si el tutor tiene el curso completo activo (D-093)", () => {
    const base = { tutor: { id: "t1", nombres: "A", apellidos: "B", correo: "a@x.example", estado: "activo" }, fechaInicio: "2026-12-01T15:00:00.000Z", fechaFin: null, motivo: null, asignadoPor: { id: "x", nombres: "X", apellidos: "Y" } }
    const completo = { ...base, id: "1", asignatura: null, estado: "activa" } as AsignacionTutorApi
    expect(yaCubiertoPorCursoCompleto([completo], "t1")).toBe(true)
    expect(yaCubiertoPorCursoCompleto([completo], "t2")).toBe(false)
    expect(yaCubiertoPorCursoCompleto([{ ...completo, estado: "suspendida" }], "t1")).toBe(false)
    expect(yaCubiertoPorCursoCompleto([{ ...completo, asignatura: { id: "a", nombre: "N" } }], "t1")).toBe(false)
  })

  it("lee la forma real de GET /tutor/cursos/:id (todo dentro de «curso»)", () => {
    const respuesta = {
      curso: {
        id: "c1",
        nombre: "Curso",
        descripcion: null,
        convocatoria: { id: "v1", nombre: "V", estado: "abierta" },
        programa: { id: "p1", codigo: "P", nombre: "Programa" },
        periodo: { id: "pe1", codigo: "2027-1", nombre: "Período" },
        fechaInicio: "2027-03-01",
        fechaFin: "2027-06-30",
        estado: "en_curso",
        estadoEtiqueta: "En curso",
        alcanceCompleto: false,
        soloLectura: false,
        modulos: [{ id: "m1", nombre: "M", descripcion: null, orden: 1, asignaturas: [{ id: "a1", moduloId: "m1", nombre: "A", descripcion: null, orden: 1, alcanzada: true }] }],
        asignaturasDirectas: [],
        estudiantes: [{ matriculaId: "x", nombres: "Ana", apellidos: "Mora", correo: "ana@x.example" }],
      },
    }
    const d = aDetalleTutor(respuesta as Parameters<typeof aDetalleTutor>[0])
    expect(d.modulos[0].asignaturas[0].alcanzada).toBe(true)
    expect(d.estudiantes).toHaveLength(1)
    expect(d.asignaturasDirectas).toEqual([])
    expect(d.curso.alcanceCompleto).toBe(false)
    expect("modulos" in d.curso).toBe(false)
  })
})
