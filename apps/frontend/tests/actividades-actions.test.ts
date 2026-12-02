import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ rol: "tutor" as string | null }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.rol ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/actividades/api", async (original) => ({
  ...(await original<typeof import("@/lib/actividades/api")>()),
  crearActividad: vi.fn(),
  editarActividad: vi.fn(),
  cambiarEstadoActividad: vi.fn(),
  quitarAdjunto: vi.fn(),
  verEntrega: vi.fn(),
}))

import * as api from "@/lib/actividades/api"
import { cambiarEstadoActividadAction, cargarEntregaAction, crearActividadAction, editarActividadAction, quitarAdjuntoAction } from "@/lib/actividades/actions"
import type { DatosActividad } from "@/lib/actividades/tipos"

const datos: DatosActividad = { titulo: "  Ensayo  ", descripcion: "  ", instrucciones: null, fechaPublicacion: "2026-12-05T08:00", fechaVencimiento: "2026-12-10T23:59", intentosMaximos: 2, modalidad: "individual", conjuntoId: null }
const exito = { ok: true as const, datos: { actividad: { id: "nueva1" } } }

beforeEach(() => {
  estado.rol = "tutor"
  vi.clearAllMocks()
})

describe("acciones de actividades", () => {
  it("crear: normaliza (recorta, vacío = null, sin conjunto si es individual) y devuelve el id", async () => {
    vi.mocked(api.crearActividad).mockResolvedValue(exito as never)
    const r = await crearActividadAction("as1", { ...datos, conjuntoId: null })
    expect(r).toEqual({ ok: true, actividadId: "nueva1" })
    expect(vi.mocked(api.crearActividad).mock.calls[0]).toEqual(["as1", { titulo: "Ensayo", descripcion: null, instrucciones: null, fechaPublicacion: "2026-12-05T08:00", fechaVencimiento: "2026-12-10T23:59", intentosMaximos: 2, modalidad: "individual", conjuntoId: null }])
  })

  it("solo el tutor escribe: administrador, coordinador, estudiante y sin sesión quedan fuera sin llamar al backend", async () => {
    for (const rol of ["admin", "coordinador", "postulante", null]) {
      estado.rol = rol
      const r = await crearActividadAction("as1", datos)
      expect(r, String(rol)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/permiso/) })
      expect(await editarActividadAction("a1", datos, false)).toMatchObject({ ok: false })
      expect(await cambiarEstadoActividadAction("a1", "publicar")).toMatchObject({ ok: false })
      expect(await quitarAdjuntoAction("a1", "f1", null, false)).toMatchObject({ ok: false })
    }
    expect(api.crearActividad).not.toHaveBeenCalled()
    expect(api.editarActividad).not.toHaveBeenCalled()
    expect(api.cambiarEstadoActividad).not.toHaveBeenCalled()
    expect(api.quitarAdjunto).not.toHaveBeenCalled()
  })

  it("ids inválidos o de tipo incorrecto no se envían", async () => {
    for (const id of ["../x", "a/b", "", "a".repeat(41), undefined, 5, { a: 1 }]) {
      expect(await crearActividadAction(id as never, datos), String(id)).toMatchObject({ ok: false })
      expect(await editarActividadAction(id as never, datos, false), String(id)).toMatchObject({ ok: false })
      expect(await cambiarEstadoActividadAction(id as never, "publicar"), String(id)).toMatchObject({ ok: false })
      expect(await quitarAdjuntoAction("a1", id as never, null, false), String(id)).toMatchObject({ ok: false })
      expect(await cargarEntregaAction(id as never), String(id)).toMatchObject({ ok: false })
    }
    expect(api.crearActividad).not.toHaveBeenCalled()
    expect(api.editarActividad).not.toHaveBeenCalled()
  })

  it("datos mal formados (título que no es texto, fechas sin formato) se rechazan antes de enviar", async () => {
    expect(await crearActividadAction("as1", { ...datos, titulo: { trim: () => "x" } as never })).toMatchObject({ ok: false })
    expect(await crearActividadAction("as1", { ...datos, fechaPublicacion: "05/12/2026" })).toMatchObject({ ok: false })
    expect(await crearActividadAction("as1", { ...datos, modalidad: "otra" as never })).toMatchObject({ ok: false })
    expect(await crearActividadAction("as1", null as never)).toMatchObject({ ok: false })
    expect(api.crearActividad).not.toHaveBeenCalled()
  })

  it("editar tras publicar exige motivo", async () => {
    const r = await editarActividadAction("a1", datos, true)
    expect(r).toMatchObject({ ok: false, mensaje: expect.stringMatching(/motivo/) })
    vi.mocked(api.editarActividad).mockResolvedValue(exito as never)
    expect(await editarActividadAction("a1", { ...datos, motivo: "  Corrección de redacción " }, true)).toEqual({ ok: true })
    expect(vi.mocked(api.editarActividad).mock.calls[0][1]).toMatchObject({ motivo: "Corrección de redacción" })
  })

  it("el error del backend se traduce por su código", async () => {
    vi.mocked(api.editarActividad).mockResolvedValue({ ok: false, estado: 409, error: "fechas-no-editables", mensaje: "x" })
    const r = await editarActividadAction("a1", datos, false)
    expect(r).toMatchObject({ ok: false, mensaje: expect.stringMatching(/fechas ya no se pueden cambiar/) })
  })

  it("publicar, retirar y borrar usan una lista cerrada de acciones; retirar lleva motivo", async () => {
    vi.mocked(api.cambiarEstadoActividad).mockResolvedValue({ ok: true, datos: {} })
    expect(await cambiarEstadoActividadAction("a1", "publicar")).toEqual({ ok: true })
    expect(await cambiarEstadoActividadAction("a1", "borrar")).toEqual({ ok: true })
    expect(await cambiarEstadoActividadAction("a1", "../../x" as never)).toMatchObject({ ok: false })
    expect(await cambiarEstadoActividadAction("a1", "retirar")).toMatchObject({ ok: false, mensaje: expect.stringMatching(/motivo/) })
    expect(await cambiarEstadoActividadAction("a1", "retirar", { toString: () => "motivo largo" } as never)).toMatchObject({ ok: false })
    expect(await cambiarEstadoActividadAction("a1", "retirar", "  Se publicó por error ")).toEqual({ ok: true })
    expect(vi.mocked(api.cambiarEstadoActividad).mock.calls.map((c) => [c[1], c[2]])).toEqual([
      ["publicar", undefined],
      ["borrar", undefined],
      ["retirar", "Se publicó por error"],
    ])
  })

  it("quitar un adjunto exige motivo cuando la pantalla lo pide", async () => {
    vi.mocked(api.quitarAdjunto).mockResolvedValue(exito as never)
    expect(await quitarAdjuntoAction("a1", "f1", null, true)).toMatchObject({ ok: false })
    expect(await quitarAdjuntoAction("a1", "f1", "ab", false)).toMatchObject({ ok: false })
    expect(await quitarAdjuntoAction("a1", "f1", "  ", false)).toEqual({ ok: true })
    expect(await quitarAdjuntoAction("a1", "f1", "Archivo equivocado", true)).toEqual({ ok: true })
  })

  it("ver una entrega la pueden pedir el tutor, el administrador y el coordinador, no el estudiante", async () => {
    vi.mocked(api.verEntrega).mockResolvedValue({ ok: true, datos: { entrega: { id: "e1" } } } as never)
    for (const rol of ["tutor", "admin", "coordinador"]) {
      estado.rol = rol
      expect(await cargarEntregaAction("e1"), rol).toMatchObject({ ok: true })
    }
    // El tutor usa el prefijo del tutor; administrador y coordinador, el de consulta.
    expect(vi.mocked(api.verEntrega).mock.calls.map((c) => c[1])).toEqual([true, false, false])
    estado.rol = "postulante"
    expect(await cargarEntregaAction("e1")).toMatchObject({ ok: false })
    expect(api.verEntrega).toHaveBeenCalledTimes(3)
  })
})
