import { describe, expect, it } from "vitest"
import { botonListo, inclinacionDe, inicialesDeCorreo } from "@/lib/auth/login-ui"

describe("inicialesDeCorreo", () => {
  it("toma dos letras cuando la parte local tiene dos palabras", () => {
    expect(inicialesDeCorreo("maria.herrera@posgrado.example")).toBe("MH")
    expect(inicialesDeCorreo("juan_perez-lopez@x.example")).toBe("JP")
  })
  it("toma una sola letra con una palabra y pone mayúscula", () => {
    expect(inicialesDeCorreo("mherrera@posgrado.example")).toBe("M")
    expect(inicialesDeCorreo("  ñandú@x.example")).toBe("Ñ")
  })
  it("ignora símbolos y espacios; vacío si no hay nada útil", () => {
    expect(inicialesDeCorreo("")).toBe("")
    expect(inicialesDeCorreo("   ")).toBe("")
    expect(inicialesDeCorreo("@dominio.example")).toBe("")
    expect(inicialesDeCorreo("...@x.example")).toBe("")
    expect(inicialesDeCorreo("+ana@x.example")).toBe("A")
  })
})

describe("botonListo", () => {
  it("exige correo y contraseña cuando la contraseña se valida", () => {
    expect(botonListo({ correo: "a@x.example", contrasena: "", exigeContrasena: true })).toBe(false)
    expect(botonListo({ correo: "", contrasena: "x", exigeContrasena: true })).toBe(false)
    expect(botonListo({ correo: "  ", contrasena: "x", exigeContrasena: true })).toBe(false)
    expect(botonListo({ correo: "a@x.example", contrasena: "x", exigeContrasena: true })).toBe(true)
  })
  it("en demostración basta el correo", () => {
    expect(botonListo({ correo: "a@x.example", contrasena: "", exigeContrasena: false })).toBe(true)
    expect(botonListo({ correo: "", contrasena: "", exigeContrasena: false })).toBe(false)
  })
})

describe("inclinacionDe", () => {
  const rect = { left: 100, top: 100, width: 400, height: 200 }
  it("en el centro no inclina", () => {
    expect(inclinacionDe(300, 200, rect)).toEqual({ rx: 0, ry: 0 })
  })
  it("el puntero en una esquina da la inclinación máxima de ese lado, acotado al máximo", () => {
    expect(inclinacionDe(500, 100, rect, 4)).toEqual({ rx: 4, ry: 4 })
    expect(inclinacionDe(100, 300, rect, 4)).toEqual({ rx: -4, ry: -4 })
  })
  it("acota cuando el puntero está fuera y no falla con rectángulos vacíos", () => {
    expect(inclinacionDe(5000, -5000, rect, 3)).toEqual({ rx: 3, ry: 3 })
    expect(inclinacionDe(1, 1, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ rx: 0, ry: 0 })
  })
})
