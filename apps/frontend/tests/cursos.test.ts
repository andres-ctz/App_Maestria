import { describe, expect, it } from "vitest"
import { SIN_MODULO, etiquetaEstadoCurso, mensajeErrorCurso, permisosEstructura, rangoFechasCurso } from "@/lib/cursos/tipos"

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
})
