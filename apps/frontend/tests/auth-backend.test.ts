import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { rutaPermitidaParaRol } from "@/lib/access"
import { obtenerAuthService } from "@/lib/auth/auth-service"
import {
  aUsuarioFrontend,
  iniciarSesionBackend,
  obtenerCuentaBackend,
  type UsuarioBackend,
} from "@/lib/auth/backend"
import { demoHabilitado, modoAuth, urlBackend } from "@/lib/auth/constants"
import { resolverSesion, serializarSesion } from "@/lib/auth/sesion"

const API = "http://localhost:3001/api/v1"

const jorge: UsuarioBackend = {
  id: "cuid-jorge",
  nombres: "Jorge",
  apellidos: "Paredes",
  correo: "jparedes@posgrado.example",
  roles: ["coordinador", "tutor"],
  estado: "activo",
  protegida: false,
}

function respuesta(status: number, cuerpo: unknown, setCookie?: string): Response {
  const headers = new Headers({ "content-type": "application/json" })
  if (setCookie) headers.append("set-cookie", setCookie)
  return new Response(JSON.stringify(cuerpo), { status, headers })
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("selección del proveedor", () => {
  it("con AUTH_BACKEND_URL usa el backend y apaga la demostración", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("AUTH_BACKEND_URL", `${API}/`)
    expect(urlBackend()).toBe(API)
    expect(modoAuth()).toBe("backend")
    expect(demoHabilitado()).toBe(false)
    expect(obtenerAuthService().modo).toBe("backend")
  })

  it("en modo backend una cookie de demostración fabricada no crea sesión", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("AUTH_BACKEND_URL", API)
    expect(resolverSesion(serializarSesion("u-admin", "admin"))).toBeNull()
  })

  it("sin AUTH_BACKEND_URL se mantiene el comportamiento anterior", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("AUTH_BACKEND_URL", "")
    expect(modoAuth()).toBe("demo")
    vi.stubEnv("NODE_ENV", "production")
    expect(modoAuth()).toBe("no-disponible")
  })
})

describe("cuenta del backend en el frontend", () => {
  it("convierte roles y nombre, y conserva el id del backend aunque el correo sea de una cuenta de demostración", () => {
    const u = aUsuarioFrontend(jorge)
    expect(u).toMatchObject({
      id: "cuid-jorge",
      nombre: "Jorge Paredes",
      email: "jparedes@posgrado.example",
      roles: ["coordinador", "tutor"],
      iniciales: "JP",
      estado: "activo",
    })
    expect(aUsuarioFrontend({ ...jorge, roles: ["administrador"] }).roles).toEqual(["admin"])
  })

  it("el postulante nuevo conserva el id del backend y una situación vacía", () => {
    const u = aUsuarioFrontend({ ...jorge, id: "cuid-x", correo: "nueva@correo.example", roles: ["postulante"] })
    expect(u.id).toBe("cuid-x")
    expect(u.situacion).toEqual({ tienePostulaciones: true, tieneMatricula: false })
  })

  it("la matrícula del postulante viene del backend y no de los datos de demostración", () => {
    const conMatricula = { ...jorge, id: "cuid-x", correo: "nueva@correo.example", roles: ["postulante" as const], situacion: { tieneMatricula: true } }
    expect(aUsuarioFrontend(conMatricula).situacion?.tieneMatricula).toBe(true)
    // Misma persona que una cuenta demo con matrícula, pero el backend dice que no la tiene.
    const demoConMatricula = { ...conMatricula, correo: "valeria.gutierrez@correo.example", situacion: { tieneMatricula: false } }
    expect(aUsuarioFrontend(demoConMatricula).situacion?.tieneMatricula).toBe(false)
    expect(aUsuarioFrontend({ ...demoConMatricula, situacion: undefined }).situacion?.tieneMatricula).toBe(false)
  })
})

describe("cliente del backend", () => {
  beforeEach(() => vi.stubEnv("AUTH_BACKEND_URL", API))

  it("inicia sesión, toma el token de la cookie y reenvía la IP del navegador", async () => {
    const fetchMock = vi.fn(async () =>
      respuesta(200, { usuario: jorge }, "am_sesion=tok_123; Path=/; HttpOnly; SameSite=Lax"),
    )
    vi.stubGlobal("fetch", fetchMock)

    const r = await iniciarSesionBackend("jparedes@posgrado.example", "Maestria2026", { ip: "203.0.113.7" })

    expect(r).toMatchObject({ ok: true, token: "tok_123", cuenta: { id: "cuid-jorge" } })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`${API}/auth/inicio-sesion`)
    expect((init.headers as Record<string, string>)["x-forwarded-for"]).toBe("203.0.113.7")
    expect(JSON.parse(String(init.body))).toEqual({ correo: "jparedes@posgrado.example", contrasena: "Maestria2026" })
  })

  it.each([
    [401, { error: "credenciales" }, "credenciales"],
    [400, { message: ["correo"] }, "credenciales"],
    [403, { error: "desactivada" }, "desactivada"],
    [403, { error: "correo-no-verificado" }, "correo-no-verificado"],
    [429, { message: "Demasiados intentos" }, "demasiados-intentos"],
    [500, {}, "no-disponible"],
  ])("traduce la respuesta %i a «%s»", async (status, cuerpo, esperado) => {
    vi.stubGlobal("fetch", vi.fn(async () => respuesta(status, cuerpo)))
    expect(await iniciarSesionBackend("a@correo.example", "x")).toEqual({ ok: false, error: esperado })
  })

  it("si la respuesta 200 no trae el token, no inicia sesión", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => respuesta(200, { usuario: jorge })))
    expect(await iniciarSesionBackend("a@correo.example", "x")).toEqual({ ok: false, error: "no-disponible" })
  })

  it("si el backend no responde, devuelve «no-disponible»", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("ECONNREFUSED"))))
    expect(await iniciarSesionBackend("a@correo.example", "x")).toEqual({ ok: false, error: "no-disponible" })
    expect(await obtenerCuentaBackend("tok")).toBeNull()
  })

  it("valida la sesión enviando el token como cookie", async () => {
    const fetchMock = vi.fn(async () => respuesta(200, { usuario: jorge }))
    vi.stubGlobal("fetch", fetchMock)
    expect((await obtenerCuentaBackend("tok_123"))?.email).toBe("jparedes@posgrado.example")
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect((init.headers as Record<string, string>).cookie).toBe("am_sesion=tok_123")

    vi.stubGlobal("fetch", vi.fn(async () => respuesta(401, { error: "sesion-expirada" })))
    expect(await obtenerCuentaBackend("tok_123")).toBeNull()
    expect(await obtenerCuentaBackend(undefined)).toBeNull()
  })
})

describe("comprobación optimista del proxy", () => {
  it("solo deja abrir las rutas del rol activo", () => {
    expect(rutaPermitidaParaRol("/usuarios", "admin")).toBe(true)
    expect(rutaPermitidaParaRol("/usuarios", "tutor")).toBe(false)
    expect(rutaPermitidaParaRol("/login", "tutor")).toBe(true)
  })
})
