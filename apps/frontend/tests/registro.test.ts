import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { registrarAction, reenviarVerificacionAction, verificarCorreoAction } from "@/lib/registro/actions"

// Vitest eleva vi.mock por encima de las importaciones.
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }),
}))

const API = "http://localhost:3001/api/v1"

function formulario(datos: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(datos)) f.set(k, v)
  return f
}

const completo = {
  tipoIdentificacion: "cedula",
  numeroIdentificacion: "9912340000",
  nombres: "Daniela",
  apellidos: "Ortiz Vera",
  correo: "daniela.ortiz@correo.example",
  telefono: "+593 98 111 2233",
  contrasena: "Postula2026",
  confirmacion: "Postula2026",
}

function respuesta(status: number, cuerpo: unknown) {
  return new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } })
}

beforeEach(() => vi.stubEnv("AUTH_BACKEND_URL", API))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("registro de postulantes", () => {
  it("no llama al backend si faltan campos o las contraseñas no coinciden, y conserva lo escrito sin la contraseña", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    const r1 = await registrarAction({}, formulario({ ...completo, telefono: "" }))
    expect(r1.error).toBe("Completa todos los campos.")
    const r2 = await registrarAction({}, formulario({ ...completo, confirmacion: "Otra2026x" }))
    expect(r2.error).toBe("Las contraseñas no coinciden.")
    expect(r2.valores?.correo).toBe(completo.correo)
    expect(r2.valores).not.toHaveProperty("contrasena")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("envía los datos sin la confirmación, reenvía la IP del navegador y muestra el mensaje del backend", async () => {
    const fetchMock = vi.fn(async () => respuesta(202, { mensaje: "Revisa tu correo" }))
    vi.stubGlobal("fetch", fetchMock)

    const r = await registrarAction({}, formulario(completo))

    expect(r).toEqual({ ok: true, mensaje: "Revisa tu correo", correo: completo.correo })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`${API}/auth/registro`)
    expect((init.headers as Record<string, string>)["x-forwarded-for"]).toBe("203.0.113.9")
    const cuerpo = JSON.parse(String(init.body))
    expect(cuerpo).not.toHaveProperty("confirmacion")
    expect(cuerpo.contrasena).toBe("Postula2026")
  })

  it("muestra los errores del backend y el límite de intentos", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => respuesta(409, { error: "identificacion-registrada", mensaje: "Ya existe una cuenta con esta identificación." })))
    expect((await registrarAction({}, formulario(completo))).error).toBe("Ya existe una cuenta con esta identificación.")

    vi.stubGlobal("fetch", vi.fn(async () => respuesta(400, { message: ["Escribe un número de teléfono válido."] })))
    expect((await registrarAction({}, formulario(completo))).error).toBe("Escribe un número de teléfono válido.")

    vi.stubGlobal("fetch", vi.fn(async () => respuesta(429, {})))
    expect((await registrarAction({}, formulario(completo))).error).toMatch(/Demasiados intentos/)

    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("ECONNREFUSED"))))
    expect((await registrarAction({}, formulario(completo))).error).toMatch(/no está disponible/)
  })
})

describe("verificación del correo", () => {
  it("confirma con el token y reenvía el enlace", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => respuesta(200, { mensaje: "Tu correo quedó confirmado." })))
    expect(await verificarCorreoAction({}, formulario({ token: "t".repeat(43) }))).toEqual({ ok: true, mensaje: "Tu correo quedó confirmado." })

    vi.stubGlobal("fetch", vi.fn(async () => respuesta(400, { error: "token-expirado", mensaje: "El enlace venció. Pide uno nuevo." })))
    expect(await verificarCorreoAction({}, formulario({ token: "t".repeat(43) }))).toEqual({ error: "El enlace venció. Pide uno nuevo." })

    vi.stubGlobal("fetch", vi.fn(async () => respuesta(202, { mensaje: "Revisa tu correo" })))
    expect(await reenviarVerificacionAction({}, formulario({ correo: "a@correo.example" }))).toEqual({ ok: true, mensaje: "Revisa tu correo" })
    expect((await reenviarVerificacionAction({}, formulario({ correo: "" }))).error).toBe("Escribe tu correo electrónico.")
  })
})
