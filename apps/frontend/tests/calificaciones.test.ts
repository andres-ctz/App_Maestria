import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ rol: "tutor" as string | null }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.rol ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/actividades/api", async (original) => ({
  ...(await original<typeof import("@/lib/actividades/api")>()),
  calificarEntrega: vi.fn(),
  penalizarEntrega: vi.fn(),
  ajustarIntegrante: vi.fn(),
  registrarSinEntrega: vi.fn(),
  publicarCalificaciones: vi.fn(),
  verEntrega: vi.fn(),
}))

import * as api from "@/lib/actividades/api"
import { ajustarAction, calificarAction, penalizarAction, publicarCalificacionesAction, registrarSinEntregaAction } from "@/lib/actividades/actions"
import { rutaBackendArchivoRetroalimentacion, SUBIDAS } from "@/lib/actividades/rutas-api"
import { aActividadEstudiante, aDetalleEntrega, aEntregasDeActividad, CODIGOS_CONOCIDOS, leerNota, mensajeErrorActividad, notaLegible, notaValida, type ActividadEstudianteApi, type DetalleEntregaApi, type EntregasDeActividadApi } from "@/lib/actividades/tipos"

beforeEach(() => {
  estado.rol = "tutor"
  vi.clearAllMocks()
  vi.mocked(api.verEntrega).mockResolvedValue({ ok: true, datos: { entrega: { id: "e1" } } } as never)
})

describe("notas (D-163)", () => {
  it("leerNota admite coma o punto y hasta 2 decimales, de 0 a 100", () => {
    expect(leerNota("85,5")).toBe(85.5)
    expect(leerNota(" 70 ")).toBe(70)
    expect(leerNota("100")).toBe(100)
    expect(leerNota("0.25")).toBe(0.25)
    for (const mal of ["", "101", "-1", "85,555", "ochenta", "1e2", "85,", ",5"]) expect(leerNota(mal), mal).toBeNull()
  })

  it("notaValida y notaLegible", () => {
    expect(notaValida(99.99)).toBe(true)
    expect(notaValida(99.999)).toBe(false)
    expect(notaValida(Number.NaN)).toBe(false)
    expect(notaLegible(85.5)).toBe("85,5")
    expect(notaLegible(90)).toBe("90")
  })

  it("los códigos de error de la calificación tienen mensaje propio", () => {
    for (const codigo of ["nota-invalida", "calificaciones-ya-publicadas", "actividad-abierta", "ya-entrego", "calificaciones-solo-lectura", "sin-calificacion"]) {
      expect(CODIGOS_CONOCIDOS).toContain(codigo)
      expect(mensajeErrorActividad(codigo, "x")).not.toBe("x")
    }
  })
})

describe("adaptadores tolerantes a respuestas sin la fase B", () => {
  it("sin `calificaciones` ni `calificacion`, la interfaz no ofrece calificar y no falla", () => {
    const entregas = aEntregasDeActividad({ actividad: {}, curso: {}, totales: {}, sujetos: [{ tipo: "estudiante", integrantes: null }], sinGrupo: null, gruposPorDebajoDelMinimo: null } as unknown as EntregasDeActividadApi)
    expect(entregas.calificaciones).toMatchObject({ puedeCalificar: false, puedePublicar: false, publicadasEn: null })
    expect(entregas.sujetos[0]!.calificacion).toBeNull()
    const detalle = aDetalleEntrega({ entrega: { sujeto: { integrantes: [] }, intentos: null, calificacion: { integrantes: null, archivos: null, historial: null } } } as unknown as DetalleEntregaApi)
    expect(detalle.entrega.calificacion).toMatchObject({ integrantes: [], archivos: [], historial: [] })
    const est = aActividadEstudiante({ adjuntos: [], avisos: [], intentos: [], miGrupo: null } as unknown as ActividadEstudianteApi)
    expect(est.nota).toBeNull()
    expect(est.calificacion).toBeNull()
  })
})

describe("rutas de la retroalimentación", () => {
  it("la descarga usa el prefijo del rol activo y rechaza ids inválidos", () => {
    expect(rutaBackendArchivoRetroalimentacion("tutor", "c1", "f1")).toBe("/tutor/calificaciones/c1/archivos/f1")
    expect(rutaBackendArchivoRetroalimentacion("postulante", "c1", "f1")).toBe("/mi-curso/actividades/calificaciones/c1/archivos/f1")
    expect(rutaBackendArchivoRetroalimentacion("coordinador", "c1", "f1")).toBe("/calificaciones/c1/archivos/f1")
    for (const mal of ["../x", "a/b", "", undefined]) expect(rutaBackendArchivoRetroalimentacion("tutor", mal, "f1")).toBeNull()
  })

  it("la subida de retroalimentación es solo del tutor y va a la entrega", () => {
    expect(SUBIDAS.retroalimentacion.roles).toEqual(["tutor"])
    expect(SUBIDAS.retroalimentacion.ruta(["e1"])).toBe("/tutor/entregas/e1/retroalimentacion/archivos")
  })
})

describe("acciones de calificación", () => {
  it("solo el tutor califica, penaliza, ajusta, registra «Sin entrega» y publica", async () => {
    for (const rol of ["admin", "coordinador", "postulante", null]) {
      estado.rol = rol
      expect(await calificarAction("e1", { intentoId: "i1", nota: 80, retroalimentacion: null, motivo: null }), String(rol)).toMatchObject({ ok: false })
      expect(await penalizarAction("e1", 5, "Motivo válido")).toMatchObject({ ok: false })
      expect(await ajustarAction("e1", "m1", 70, "Justificación")).toMatchObject({ ok: false })
      expect(await registrarSinEntregaAction("a1", { todos: true })).toMatchObject({ ok: false })
      expect(await publicarCalificacionesAction("a1")).toMatchObject({ ok: false })
    }
    for (const f of [api.calificarEntrega, api.penalizarEntrega, api.ajustarIntegrante, api.registrarSinEntrega, api.publicarCalificaciones]) expect(f).not.toHaveBeenCalled()
  })

  it("calificar valida la nota y normaliza el texto; devuelve la entrega actualizada", async () => {
    expect(await calificarAction("e1", { intentoId: "i1", nota: 100.5, retroalimentacion: null, motivo: null })).toMatchObject({ ok: false, mensaje: expect.stringMatching(/0 a 100/) })
    expect(await calificarAction("e1", { intentoId: "../i", nota: 80, retroalimentacion: null, motivo: null })).toMatchObject({ ok: false })
    expect(api.calificarEntrega).not.toHaveBeenCalled()
    vi.mocked(api.calificarEntrega).mockResolvedValue({ ok: true, datos: {} } as never)
    const r = await calificarAction("e1", { intentoId: "i1", nota: 85.5, retroalimentacion: "  Bien  ", motivo: "  " })
    expect(r).toEqual({ ok: true, entrega: { id: "e1" } })
    expect(vi.mocked(api.calificarEntrega).mock.calls[0]).toEqual(["e1", { intentoId: "i1", nota: 85.5, retroalimentacion: "Bien" }])
  })

  it("penalizar y ajustar exigen motivo o justificación", async () => {
    expect(await penalizarAction("e1", 5, "  ")).toMatchObject({ ok: false })
    expect(await ajustarAction("e1", "m1", 70, "")).toMatchObject({ ok: false })
    expect(api.penalizarEntrega).not.toHaveBeenCalled()
    expect(api.ajustarIntegrante).not.toHaveBeenCalled()
  })

  it("«Sin entrega» solo reenvía sujetos conocidos", async () => {
    expect(await registrarSinEntregaAction("a1", { matriculaId: "../m" })).toMatchObject({ ok: false })
    expect(await registrarSinEntregaAction("a1", { otro: 1 } as never)).toMatchObject({ ok: false })
    vi.mocked(api.registrarSinEntrega).mockResolvedValue({ ok: true, datos: { registradas: 2, omitidas: 1 } } as never)
    expect(await registrarSinEntregaAction("a1", { todos: true, extra: "x" } as never)).toEqual({ ok: true, registradas: 2, omitidas: 1 })
    expect(vi.mocked(api.registrarSinEntrega).mock.calls[0]).toEqual(["a1", { todos: true }])
  })
})
