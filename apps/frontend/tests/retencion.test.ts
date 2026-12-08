import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sesion = vi.hoisted(() => ({ actual: null as null | { rolActivo: string; cuenta: { roles: string[] } } }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => sesion.actual }))

import { existsSync } from "node:fs"
import { join } from "node:path"
import { puedeAcceder, rutaPermitidaParaRol } from "@/lib/access"
import { buscarRuta } from "@/lib/modules"
import { ESTRUCTURA_NAVEGACION, ICONOS_NAVEGACION } from "@/lib/navigation"
import { guardarRetencionAction } from "@/lib/retencion/actions"
import {
  aConfiguracionRetencion,
  aPrevisualizacion,
  datosEnviadosAnonimizados,
  ETIQUETA_CONTEO,
  CLAVES_CONTEO,
  LIMITES_RETENCION,
  NUNCA_SE_BORRA,
  plazosDesde,
  RANGOS_PREDETERMINADOS,
  requiereConfirmacion,
  textoArchivoEliminado,
  textoPlazo,
  validarPlazosFormulario,
  valoresDesde,
  type Plazos,
} from "@/lib/retencion/tipos"
import { aDiagnostico, confirmacionCoincide, validarPedido } from "@/lib/usuarios/anonimizacion"
import { anonimizarUsuarioAction, diagnosticarAnonimizacionAction } from "@/lib/usuarios/actions"
import { datosPersonalesEnviados } from "@/lib/postulaciones/tipos"
import { hrefAuditoria } from "@/lib/auditoria/tipos"

const API = "http://backend.test/api/v1"
const SIN: Plazos = { documentosAnios: null, anonimizacionAnios: null, auditoriaAnios: null, sesionesDias: null, notificacionesMeses: null }
const SUGERIDOS: Plazos = { documentosAnios: 2, anonimizacionAnios: 2, auditoriaAnios: 5, sesionesDias: 90, notificacionesMeses: 12 }
const fecha = (texto: string) => ({ iso: "2026-12-07T08:00:00.000Z", texto })

const respuesta = {
  version: 3,
  aplicar: false,
  plazos: SIN,
  rangos: { ...RANGOS_PREDETERMINADOS },
  sugeridos: SUGERIDOS,
  expedientePermanente: true,
  auditoriaPurgable: false,
  ultimoDiaEjecutado: "06/12/2026",
  ultimaEjecucion: {
    iniciadaEn: fecha("07/12/2026 03:00"),
    terminadaEn: fecha("07/12/2026 03:01"),
    resultado: "completa",
    conteos: { postulaciones: 1, archivosEliminados: 2, archivosSueltos: 0, usuariosAnonimizados: 1, sesiones: 5, enlacesCuenta: 0, envios: 0, notificaciones: 0, eventos: 0 },
    errores: [],
  },
  actualizadoEn: fecha("07/12/2026 10:00"),
  actualizadoPor: { nombre: "Rosa Salazar" },
}

describe("validación de plazos (D-401, mismas reglas que el backend)", () => {
  const rangos = RANGOS_PREDETERMINADOS
  it("sin ningún plazo (todo se conserva) es válido", () => {
    expect(validarPlazosFormulario(valoresDesde(SIN), rangos)).toEqual({})
  })
  it("los valores sugeridos son válidos", () => {
    expect(validarPlazosFormulario(valoresDesde(SUGERIDOS), rangos)).toEqual({})
  })
  it("cada plazo respeta su rango y debe ser entero", () => {
    const prueba = (clave: keyof Plazos, texto: string) => {
      const v = valoresDesde(SIN)
      v[clave] = { conservar: false, texto }
      if (clave === "anonimizacionAnios") v.documentosAnios = { conservar: false, texto: "1" }
      return validarPlazosFormulario(v, rangos)[clave]
    }
    expect(prueba("documentosAnios", "0")).toMatch(/de 1 a 20 años/)
    expect(prueba("documentosAnios", "21")).toMatch(/de 1 a 20 años/)
    expect(prueba("documentosAnios", "20")).toBeUndefined()
    expect(prueba("auditoriaAnios", "4")).toMatch(/de 5 a 50 años/)
    expect(prueba("sesionesDias", "29")).toMatch(/de 30 a 3650 días/)
    expect(prueba("sesionesDias", "3650")).toBeUndefined()
    expect(prueba("notificacionesMeses", "121")).toMatch(/de 1 a 120 meses/)
    for (const malo of ["", " ", "1,5", "2.5", "-3", "abc", "1e3", "99999999999"]) expect(prueba("sesionesDias", malo), malo).toMatch(/número entero/)
  })
  it("la anonimización no puede ir antes que el borrado de los documentos", () => {
    const v = valoresDesde({ ...SIN, anonimizacionAnios: 2 })
    expect(validarPlazosFormulario(v, rangos).anonimizacionAnios).toMatch(/fijar también el plazo de los documentos/)
    expect(validarPlazosFormulario(valoresDesde({ ...SIN, documentosAnios: 3, anonimizacionAnios: 2 }), rangos).anonimizacionAnios).toMatch(/no puede ocurrir antes/)
    expect(validarPlazosFormulario(valoresDesde({ ...SIN, documentosAnios: 2, anonimizacionAnios: 2 }), rangos)).toEqual({})
    expect(validarPlazosFormulario(valoresDesde({ ...SIN, documentosAnios: 2, anonimizacionAnios: 5 }), rangos)).toEqual({})
  })
  it("conservar vacía el campo y el plazo resultante es nulo", () => {
    const v = valoresDesde({ ...SUGERIDOS })
    v.sesionesDias = { conservar: true, texto: "90" }
    expect(plazosDesde(v).sesionesDias).toBeNull()
    expect(plazosDesde(v).documentosAnios).toBe(2)
    expect(valoresDesde(SIN).documentosAnios).toEqual({ conservar: true, texto: "" })
  })
  it("textoPlazo usa la unidad en singular o plural", () => {
    expect(textoPlazo(1, "años")).toBe("1 año")
    expect(textoPlazo(90, "días")).toBe("90 días")
    expect(textoPlazo(12, "meses")).toBe("12 meses")
    expect(textoPlazo(null, "años")).toMatch(/conserva/)
  })
})

describe("confirmación explícita al aplicar", () => {
  const apagada = { aplicar: false, plazos: SIN }
  it("activar pide confirmación; guardar con la retención apagada no", () => {
    expect(requiereConfirmacion(apagada, { aplicar: true, plazos: SIN })).toBe(true)
    expect(requiereConfirmacion(apagada, { aplicar: false, plazos: SUGERIDOS })).toBe(false)
  })
  it("con la retención ya activa, solo cambiar plazos pide confirmación", () => {
    const activa = { aplicar: true, plazos: SUGERIDOS }
    expect(requiereConfirmacion(activa, { aplicar: true, plazos: SUGERIDOS })).toBe(false)
    expect(requiereConfirmacion(activa, { aplicar: true, plazos: { ...SUGERIDOS, sesionesDias: 30 } })).toBe(true)
    expect(requiereConfirmacion(activa, { aplicar: false, plazos: SUGERIDOS })).toBe(false)
  })
})

describe("lectura de las respuestas del backend", () => {
  it("lee la configuración completa", () => {
    const c = aConfiguracionRetencion(respuesta)!
    expect(c.version).toBe(3)
    expect(c.aplicar).toBe(false)
    expect(c.plazos).toEqual(SIN)
    expect(c.sugeridos.sesionesDias).toBe(90)
    expect(c.rangos.auditoriaAnios).toEqual({ min: 5, max: 50, unidad: "años" })
    expect(c.ultimaEjecucion?.resultado).toBe("completa")
    expect(c.ultimaEjecucion?.conteos.archivosEliminados).toBe(2)
    expect(c.actualizadoPor).toBe("Rosa Salazar")
    expect(c.ultimoDiaEjecutado).toBe("06/12/2026")
  })
  it("sin última ejecución y con valores ausentes usa nulos y rangos predeterminados", () => {
    const c = aConfiguracionRetencion({ ...respuesta, ultimaEjecucion: null, rangos: undefined, actualizadoPor: null, ultimoDiaEjecutado: null })!
    expect(c.ultimaEjecucion).toBeNull()
    expect(c.rangos).toEqual(RANGOS_PREDETERMINADOS)
    expect(c.actualizadoPor).toBeNull()
  })
  it("rechaza respuestas mal formadas", () => {
    expect(aConfiguracionRetencion(null)).toBeNull()
    expect(aConfiguracionRetencion({ ...respuesta, version: 0 })).toBeNull()
    expect(aConfiguracionRetencion({ ...respuesta, aplicar: "si" })).toBeNull()
    expect(aConfiguracionRetencion({ ...respuesta, plazos: { ...SIN, sesionesDias: "90" } })).toBeNull()
    expect(aConfiguracionRetencion({ ...respuesta, actualizadoEn: null })).toBeNull()
    expect(aConfiguracionRetencion({ ...respuesta, ultimaEjecucion: { ...respuesta.ultimaEjecucion, resultado: "rara" } })!.ultimaEjecucion).toBeNull()
  })
  it("lee la vista previa con los tipos sin plazo como nulos", () => {
    const p = aPrevisualizacion({
      calculadaEn: fecha("07/12/2026 10:00"),
      aplicar: false,
      plazos: SIN,
      documentos: { postulaciones: 2, archivos: 5 },
      archivosSueltos: null,
      anonimizaciones: 1,
      sesiones: null,
      enlacesCuenta: null,
      notificaciones: { envios: 1, notificaciones: 2, eventos: 3 },
      auditoria: { plazoAnios: 5, purgable: false },
    })!
    expect(p.documentos).toEqual({ postulaciones: 2, archivos: 5 })
    expect(p.archivosSueltos).toBeNull()
    expect(p.notificaciones?.eventos).toBe(3)
    expect(p.auditoriaPlazoAnios).toBe(5)
    expect(aPrevisualizacion({ aplicar: false })).toBeNull()
  })
  it("todos los conteos tienen etiqueta en español", () => {
    for (const c of CLAVES_CONTEO) expect(ETIQUETA_CONTEO[c]).toMatch(/\S/)
  })
})

describe("textos de lo que se conserva y datos anonimizados", () => {
  it("nombra lo que nunca se borra y los límites de D-412", () => {
    const todo = NUNCA_SE_BORRA.join(" ")
    for (const palabra of ["matrícula", "notas", "entregas", "comprobante", "auditoría"]) expect(todo.toLowerCase()).toContain(palabra)
    expect(LIMITES_RETENCION.join(" ")).toMatch(/copias de seguridad/)
  })
  it("reconoce datosEnviados anonimizado y no lo trata como datos personales", () => {
    expect(datosEnviadosAnonimizados({ anonimizado: true })).toBe(true)
    expect(datosEnviadosAnonimizados({ correo: "a@b.example" })).toBe(false)
    expect(datosEnviadosAnonimizados(null)).toBe(false)
    expect(datosPersonalesEnviados({ anonimizado: true })).toBeNull()
    expect(datosPersonalesEnviados(null)).toBeNull()
    expect(datosPersonalesEnviados({ correo: "a@b.example", telefono: null, anonimizado: false })).toEqual({ correo: "a@b.example", telefono: null })
  })
  it("el archivo eliminado muestra DD/MM/AAAA en la zona institucional", () => {
    // 01:30 UTC del 08/12 todavía es 07/12 en Ecuador (UTC-5).
    expect(textoArchivoEliminado("2026-12-08T01:30:00.000Z", "America/Guayaquil")).toBe("Documento eliminado por retención el 07/12/2026")
    expect(textoArchivoEliminado("2026-12-08T12:00:00.000Z", "America/Guayaquil")).toBe("Documento eliminado por retención el 08/12/2026")
    expect(textoArchivoEliminado("no-es-fecha", "America/Guayaquil")).toBe("Documento eliminado por retención")
  })
  it("el enlace a la auditoría filtra por el recurso de la retención", () => {
    expect(hrefAuditoria({ recurso: "configuracion_retencion" })).toBe("/auditoria?recurso=configuracion_retencion")
  })
})

describe("pedido de eliminación (D-411)", () => {
  const diag = {
    usuario: { id: "u1", nombres: "Ana", apellidos: "Mora", correo: "ana@posgrado.example", numeroIdentificacion: "9900000001" },
    permitido: true,
    impedimentos: [],
    seBorrara: { contactosEmergencia: 1, sesiones: 2, enlacesCuenta: 0, preferencias: 3, notificaciones: 4, archivosEliminados: 5, postulacionesAnonimizadas: 1 },
    seConserva: { matriculas: 1, entregas: 2, comprobantes: 1, documentosDeAdmision: 3 },
    limites: ["La auditoría conserva el nombre."],
  }
  it("lee el diagnóstico y nunca da por permitido uno con impedimentos", () => {
    const d = aDiagnostico(diag)!
    expect(d.permitido).toBe(true)
    expect(d.seBorrara.archivosEliminados).toBe(5)
    expect(d.seConserva.entregas).toBe(2)
    const con = aDiagnostico({ ...diag, permitido: true, impedimentos: [{ codigo: "matricula-vigente", mensaje: "Tiene matrícula vigente." }] })!
    expect(con.permitido).toBe(false)
    expect(con.impedimentos).toHaveLength(1)
    expect(aDiagnostico({ ...diag, permitido: "si" })).toBeNull()
    expect(aDiagnostico(null)).toBeNull()
  })
  it("la confirmación es la identificación, sin distinguir mayúsculas ni espacios de los extremos", () => {
    expect(confirmacionCoincide(" ANON-abc ", "anon-abc")).toBe(true)
    expect(confirmacionCoincide("", "")).toBe(false)
    expect(confirmacionCoincide("9900000002", "9900000001")).toBe(false)
  })
  it("valida motivo y confirmación con mensajes en español", () => {
    expect(validarPedido("", "9900000001", "9900000001")).toMatch(/motivo/)
    expect(validarPedido("x".repeat(501), "9900000001", "9900000001")).toMatch(/500/)
    expect(validarPedido("Pidió eliminar sus datos", "otra", "9900000001")).toMatch(/identificación/)
    expect(validarPedido("Pidió eliminar sus datos", "9900000001", "9900000001")).toBeNull()
  })
})

describe("rutas y permisos", () => {
  it("/configuracion/retencion está registrada, implementada y es solo del administrador", () => {
    const r = buscarRuta("/configuracion/retencion")
    expect(r?.estado).toBe("implementada")
    expect(r?.roles).toEqual(["admin"])
    expect(r?.publica).toBeUndefined()
    for (const rol of ["coordinador", "tutor", "postulante"] as const) {
      expect(puedeAcceder("/configuracion/retencion", rol, { situacion: { tienePostulaciones: true, tieneMatricula: true } }), rol).toBe(false)
      expect(rutaPermitidaParaRol("/configuracion/retencion", rol), rol).toBe(false)
    }
    expect(puedeAcceder("/configuracion/retencion", "admin")).toBe(true)
    expect(existsSync(join(process.cwd(), "app", "(app)", "configuracion", "retencion", "page.tsx"))).toBe(true)
  })
  it("está en el menú del administrador y tiene icono", () => {
    const ids = ESTRUCTURA_NAVEGACION.admin.flatMap((s) => s.ids)
    expect(ids).toContain("configuracion-retencion")
    expect(ICONOS_NAVEGACION["configuracion-retencion"]).toBeDefined()
    for (const rol of ["coordinador", "tutor", "postulante"] as const) expect(ESTRUCTURA_NAVEGACION[rol].flatMap((s) => s.ids)).not.toContain("configuracion-retencion")
  })
})

describe("acciones: solo el administrador con backend", () => {
  const llamadas = { lista: [] as { url: string; init: RequestInit }[] }
  beforeEach(() => {
    vi.stubEnv("AUTH_BACKEND_URL", API)
    llamadas.lista = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        llamadas.lista.push({ url, init })
        return Response.json(respuesta)
      }),
    )
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    sesion.actual = null
  })

  it("guardar envía el reemplazo completo con la versión leída", async () => {
    sesion.actual = { rolActivo: "admin", cuenta: { roles: ["admin"] } }
    const r = await guardarRetencionAction(3, true, SUGERIDOS)
    expect(r.ok).toBe(true)
    expect(llamadas.lista[0].url).toBe(`${API}/retencion`)
    expect(llamadas.lista[0].init.method).toBe("PUT")
    expect(JSON.parse(String(llamadas.lista[0].init.body))).toEqual({ version: 3, aplicar: true, ...SUGERIDOS })
  })
  it.each(["coordinador", "tutor", "postulante"])("niega a %s sin llamar al backend", async (rol) => {
    sesion.actual = { rolActivo: rol, cuenta: { roles: [rol] } }
    expect((await guardarRetencionAction(3, true, SUGERIDOS)).ok).toBe(false)
    expect((await diagnosticarAnonimizacionAction("u1")).ok).toBe(false)
    expect((await anonimizarUsuarioAction("u1", "motivo", "9900000001")).ok).toBe(false)
    expect(llamadas.lista).toHaveLength(0)
  })
  it("sin sesión y sin backend tampoco guarda", async () => {
    sesion.actual = null
    expect((await guardarRetencionAction(3, true, SUGERIDOS)).ok).toBe(false)
    vi.stubEnv("AUTH_BACKEND_URL", "")
    sesion.actual = { rolActivo: "admin", cuenta: { roles: ["admin"] } }
    expect((await guardarRetencionAction(3, true, SUGERIDOS)).ok).toBe(false)
    expect(llamadas.lista).toHaveLength(0)
  })
  it("rechaza versión, bandera y plazos inválidos antes de llamar", async () => {
    sesion.actual = { rolActivo: "admin", cuenta: { roles: ["admin"] } }
    expect((await guardarRetencionAction(0, true, SUGERIDOS)).ok).toBe(false)
    expect((await guardarRetencionAction("3", true, SUGERIDOS)).ok).toBe(false)
    expect((await guardarRetencionAction(3, "si", SUGERIDOS)).ok).toBe(false)
    expect((await guardarRetencionAction(3, true, { ...SUGERIDOS, sesionesDias: "90" })).ok).toBe(false)
    expect((await guardarRetencionAction(3, true, { ...SUGERIDOS, sesionesDias: 1.5 })).ok).toBe(false)
    expect((await guardarRetencionAction(3, true, null)).ok).toBe(false)
    expect(llamadas.lista).toHaveLength(0)
  })
  it("devuelve en español el 409 de versión y el 400 de plazos", async () => {
    sesion.actual = { rolActivo: "admin", cuenta: { roles: ["admin"] } }
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "version-obsoleta", mensaje: "Otro administrador cambió la configuración." }, { status: 409 })))
    const a = await guardarRetencionAction(3, false, SIN)
    expect(a).toMatchObject({ ok: false, error: "version-obsoleta" })
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "plazos-invalidos", mensaje: "El plazo de sesiones debe ser un número entero de 30 a 3650 días." }, { status: 400 })))
    const b = await guardarRetencionAction(3, false, { ...SIN, sesionesDias: 5 })
    expect(b).toMatchObject({ ok: false, error: "plazos-invalidos" })
    expect(b.ok ? "" : b.mensaje).toMatch(/30 a 3650/)
  })
  it("anonimizar exige motivo y confirmación antes de llamar", async () => {
    sesion.actual = { rolActivo: "admin", cuenta: { roles: ["admin"] } }
    expect((await anonimizarUsuarioAction("u1", "  ", "9900000001")).ok).toBe(false)
    expect((await anonimizarUsuarioAction("u1", "motivo", "")).ok).toBe(false)
    expect((await anonimizarUsuarioAction("u1", "x".repeat(501), "9900000001")).ok).toBe(false)
    expect(llamadas.lista).toHaveLength(0)
    expect((await anonimizarUsuarioAction("u1", " Pidió eliminar sus datos ", " 9900000001 ")).ok).toBe(true)
    expect(llamadas.lista[0].url).toBe(`${API}/usuarios/u1/anonimizar`)
    expect(JSON.parse(String(llamadas.lista[0].init.body))).toEqual({ motivo: "Pidió eliminar sus datos", confirmacion: "9900000001" })
  })
})
