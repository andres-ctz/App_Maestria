import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ rol: "admin" as string | null, modo: "backend", llamadas: [] as unknown[][] }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.rol ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/auth/constants", () => ({ modoAuth: () => estado.modo }))
vi.mock("@/lib/notificaciones/api", async (original) => ({
  ...(await original<typeof import("@/lib/notificaciones/api")>()),
  guardarPreferencias: vi.fn(async (...a: unknown[]) => (estado.llamadas.push(a), { ok: true, datos: [] })),
  guardarConfiguracion: vi.fn(async (...a: unknown[]) => (estado.llamadas.push(a), { ok: true, datos: [] })),
  obtenerConfiguracion: vi.fn(async () => ({ ok: true, datos: [] })),
  obtenerHistorial: vi.fn(async (...a: unknown[]) => (estado.llamadas.push(a), { ok: true, datos: { historial: [], total: 0, pagina: 1, tamano: 20 } })),
}))

import { configuracionNotificacionesAction, guardarConfiguracionAction, guardarPreferenciasAction, historialNotificacionesAction } from "@/lib/notificaciones/actions"
import {
  aConfiguracion,
  aPaginaHistorial,
  aPreferencias,
  agruparPreferencias,
  cuerpoConfiguracion,
  cuerpoPreferencias,
  errorCorto,
  filtroHistorialDeConsulta,
  hrefHistorial,
  consultaHistorialApi,
  nombreInterruptor,
  preferenciaEditable,
  textoActualizacion,
  vistaDeConsulta,
} from "@/lib/notificaciones/tipos"

const fecha = { iso: "2026-12-05T20:30:00.000Z", texto: "05/12/2026 15:30", local: "2026-12-05T15:30" }
const pref = (o: Record<string, unknown>) => ({ categoria: "admisiones", etiqueta: "Admisiones", canal: "correo", activo: true, activoInstitucion: true, editable: true, pendienteDefinicion: false, ...o })

beforeEach(() => {
  estado.rol = "admin"
  estado.modo = "backend"
  estado.llamadas = []
})

describe("pestaña", () => {
  it("valida contra lista cerrada", () => {
    expect(vistaDeConsulta("preferencias", false)).toBe("preferencias")
    expect(vistaDeConsulta("hack", true)).toBe("bandeja")
    expect(vistaDeConsulta(undefined, true)).toBe("bandeja")
    expect(vistaDeConsulta(["historial", "x"], true)).toBe("historial")
  })
  it("configuración e historial solo para administración", () => {
    expect(vistaDeConsulta("configuracion", false)).toBe("bandeja")
    expect(vistaDeConsulta("historial", false)).toBe("bandeja")
    expect(vistaDeConsulta("configuracion", true)).toBe("configuracion")
  })
})

describe("preferencias", () => {
  it("el adaptador tolera nulos y filas rotas", () => {
    expect(aPreferencias(null)).toBeNull()
    expect(aPreferencias({ preferencias: [null, { categoria: "x", canal: "sms" }, pref({ etiqueta: null, activo: null })] })).toEqual([
      { categoria: "admisiones", etiqueta: "Admisiones", canal: "correo", activo: false, activoInstitucion: true, editable: true, pendienteDefinicion: false },
    ].map((x) => ({ ...x, activoInstitucion: true })))
  })
  it("recordatorios no es editable aunque el backend lo marque", () => {
    const [r] = aPreferencias({ preferencias: [pref({ categoria: "recordatorios", editable: true, pendienteDefinicion: false })] })!
    expect(r.pendienteDefinicion).toBe(true)
    expect(preferenciaEditable(r)).toBe(false)
  })
  it("lo desactivado por la institución no es editable", () => {
    const [p] = aPreferencias({ preferencias: [pref({ activoInstitucion: false, activo: false })] })!
    expect(preferenciaEditable(p)).toBe(false)
  })
  it("el cuerpo del PUT solo lleva filas editables con el valor elegido", () => {
    const lista = aPreferencias({
      preferencias: [pref({ canal: "interna", activo: true }), pref({ canal: "correo", activo: true }), pref({ categoria: "matriculas", activoInstitucion: false, activo: false }), pref({ categoria: "recordatorios", editable: false, pendienteDefinicion: true })],
    })!
    expect(cuerpoPreferencias(lista, { "admisiones|correo": false })).toEqual({
      preferencias: [
        { categoria: "admisiones", canal: "interna", activo: true },
        { categoria: "admisiones", canal: "correo", activo: false },
      ],
    })
  })
  it("agrupa por categoría y nombra el interruptor «Categoría — canal»", () => {
    const filas = agruparPreferencias(aPreferencias({ preferencias: [pref({ canal: "interna" }), pref({ canal: "correo" })] })!)
    expect(filas).toHaveLength(1)
    expect(Object.keys(filas[0].canales)).toEqual(["interna", "correo"])
    expect(nombreInterruptor("Admisiones", "correo")).toBe("Admisiones — correo")
  })
})

describe("configuración", () => {
  it("adapta nulos y descarta categorías desconocidas", () => {
    const l = aConfiguracion({ categorias: [{ categoria: "admisiones", etiqueta: null, activo: true, actualizadoEn: null, actualizadoPor: null }, { categoria: "otra", activo: true }, { categoria: "matriculas", activo: false, actualizadoEn: fecha, actualizadoPor: { nombres: "Ana", apellidos: "Pérez" } }] })!
    expect(l).toHaveLength(2)
    expect(textoActualizacion(l[0])).toBe("Sin cambios registrados")
    expect(textoActualizacion(l[1])).toBe("Actualizado el 05/12/2026 15:30 por Ana Pérez")
  })
  it("cuerpo del PUT", () => {
    expect(cuerpoConfiguracion([{ categoria: "admisiones", activo: false, extra: 1 } as never])).toEqual({ categorias: [{ categoria: "admisiones", activo: false }] })
  })
})

describe("historial", () => {
  it("adapta nulos", () => {
    const p = aPaginaHistorial({ historial: [null, { id: "a", destinatario: null, creadaEn: null, canales: [{ canal: "correo", estado: "raro", intentos: null, error: null }, { canal: "sms" }] }], total: "x" })!
    expect(p.historial).toHaveLength(1)
    expect(p.historial[0].canales).toEqual([{ canal: "correo", estado: "pendiente", intentos: 0, ultimoIntentoEn: null, siguienteIntentoEn: null, error: null }])
    expect(p.total).toBe(1)
  })
  it("valida filtros: enumeraciones cerradas y fechas reales", () => {
    const f = filtroHistorialDeConsulta({ usuario: "  ana  ", categoria: "admisiones", tipo: "hack", canal: "sms", estado: "fallido", desde: "2026-02-30", hasta: "2026-12-05", pagina: "3" })
    expect(f).toEqual({ usuario: "ana", categoria: "admisiones", estado: "fallido", hasta: "2026-12-05", pagina: 3 })
  })
  it("la URL y la consulta al backend conservan los filtros", () => {
    const f = filtroHistorialDeConsulta({ canal: "correo", desde: "2026-12-01", pagina: "2" })
    expect(hrefHistorial(f, 2)).toBe("/notificaciones?vista=historial&canal=correo&desde=2026-12-01&pagina=2")
    expect(consultaHistorialApi(f)).toBe("canal=correo&desde=2026-12-01&pagina=2&tamano=20")
  })
  it("trunca el error", () => {
    expect(errorCorto(null)).toBeNull()
    expect(errorCorto("x".repeat(300))!.length).toBe(120)
  })
})

describe("acciones por rol", () => {
  it("las preferencias las guarda cualquier sesión con backend", async () => {
    estado.rol = "estudiante"
    const r = await guardarPreferenciasAction([{ categoria: "admisiones", canal: "correo", activo: false }])
    expect(r.ok).toBe(true)
    expect(estado.llamadas[0][0]).toEqual([{ categoria: "admisiones", canal: "correo", activo: false }])
  })
  it("las preferencias rechazan sin sesión, sin backend y cuerpos inválidos", async () => {
    estado.rol = null
    expect((await guardarPreferenciasAction([{ categoria: "admisiones", canal: "correo", activo: true }])).ok).toBe(false)
    estado.rol = "tutor"
    expect((await guardarPreferenciasAction([{ categoria: "recordatorios", canal: "correo", activo: true }])).ok).toBe(false)
    expect((await guardarPreferenciasAction([{ categoria: "admisiones", canal: "sms", activo: true }])).ok).toBe(false)
    expect((await guardarPreferenciasAction([])).ok).toBe(false)
    estado.modo = "demo"
    expect((await guardarPreferenciasAction([{ categoria: "admisiones", canal: "correo", activo: true }])).ok).toBe(false)
    expect(estado.llamadas).toHaveLength(0)
  })
  it.each(["estudiante", "tutor", "coordinador", "postulante"])("configuración e historial niegan al rol %s", async (rol) => {
    estado.rol = rol
    expect((await configuracionNotificacionesAction()).ok).toBe(false)
    expect((await guardarConfiguracionAction([{ categoria: "admisiones", activo: false }])).ok).toBe(false)
    expect((await historialNotificacionesAction({})).ok).toBe(false)
    expect(estado.llamadas).toHaveLength(0)
  })
  it("el administrador configura y consulta, con entradas saneadas", async () => {
    expect((await configuracionNotificacionesAction()).ok).toBe(true)
    expect((await guardarConfiguracionAction([{ categoria: "admisiones", activo: false }])).ok).toBe(true)
    expect((await guardarConfiguracionAction([{ categoria: "otra", activo: false }])).ok).toBe(false)
    expect((await historialNotificacionesAction({ canal: "sms", estado: "fallido", pagina: 2 })).ok).toBe(true)
    expect(estado.llamadas[1][0]).toEqual({ estado: "fallido", pagina: 2 })
  })
})
