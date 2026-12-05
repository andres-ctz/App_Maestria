import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ rol: "tutor" as string | null }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.rol ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/calificaciones/api", async (original) => ({
  ...(await original<typeof import("@/lib/calificaciones/api")>()),
  asignarPlantillaTutor: vi.fn(),
  asignarPlantillaAdmin: vi.fn(),
  ponderarElemento: vi.fn(),
  editarPonderacion: vi.fn(),
  retirarPonderacion: vi.fn(),
}))

import * as api from "@/lib/calificaciones/api"
import {
  asignarPlantillaAdminAction,
  asignarPlantillaTutorAction,
  editarPonderacionAction,
  ponderarElementoAction,
  retirarPonderacionAction,
} from "@/lib/calificaciones/actions"
import {
  aPlan,
  aVistaPlan,
  cuerpoEditarPonderacion,
  cuerpoPonderar,
  disponiblesParaEditar,
  mensajeErrorPlan,
  motivoObligatorio,
  planConLiberadosPendientes,
  porcentaje,
  textoXdeY,
  validarMotivo,
  validarPuntos,
} from "@/lib/calificaciones/tipos"
import { puedeAcceder } from "@/lib/access"
import { buscarRuta } from "@/lib/modules"

const ok = { ok: true as const, datos: {} }
const fallo = (error: string, mensaje: string, estado = 409) => ({ ok: false as const, estado, error, mensaje })

describe("adaptadores defensivos de la Vista", () => {
  it("toleran nulos y datos ilegibles", () => {
    const v = aVistaPlan(null)
    expect(v.plan).toBeNull()
    expect(v.elementosSinPonderar).toEqual([])
    expect(v.plantillasDisponibles).toEqual([])
    expect(v.permisos).toEqual({ ponderar: false, cambiarPlantilla: false })
    expect(aPlan("x")).toBeNull()
    const v2 = aVistaPlan({ plan: { categorias: [{ id: "c", puntos: "abc", ponderaciones: [null, { elemento: null }] }] }, elementosSinPonderar: [null] })
    expect(v2.plan?.categorias[0].puntos).toBe("0.00")
    expect(v2.plan?.categorias[0].ponderaciones).toHaveLength(2)
    expect(v2.plan?.categorias[0].ponderaciones[1].elemento.tipo).toBe("actividad")
    expect(v2.elementosSinPonderar[0].propuesta).toBeNull()
  })
  it("conserva el contrato y ordena las categorías", () => {
    const v = aVistaPlan({
      asignatura: { id: "a1", nombre: "Método", cursoId: "c1", curso: "Curso", estadoCurso: "en_curso" },
      plan: {
        id: "p", plantilla: { id: "t", nombre: "Base", versionActual: 3 }, versionPlantilla: 2, totalPuntos: "100.00", usados: "30.50", disponibles: "69.50", liberados: "0.00", completo: false,
        categorias: [
          { id: "c2", nombre: "B", puntos: "40.00", orden: 1, usados: "0.00", disponibles: "40.00", liberados: "5.00", liberadosPendientes: "5.00", ponderaciones: [] },
          { id: "c1", nombre: "A", puntos: "60.00", orden: 0, usados: "30.50", disponibles: "29.50", liberados: "0.00", liberadosPendientes: "0.00", ponderaciones: [] },
        ],
      },
      elementosSinPonderar: [{ tipo: "evaluacion", id: "e1", titulo: "Quiz", estado: "publicada", invalidada: false, calificacionesPublicadas: false, propuesta: { categoriaPlanId: "c1", categoria: "A", puntos: "10.00" } }],
      plantillasDisponibles: [{ id: "t", nombre: "Base", version: 3, totalPuntos: "100.00", categorias: [{ nombre: "A", puntos: "60.00" }] }],
      permisos: { ponderar: true, cambiarPlantilla: false },
    })
    expect(v.plan?.categorias.map((c) => c.id)).toEqual(["c1", "c2"])
    expect(v.elementosSinPonderar[0].propuesta).toEqual({ categoriaPlanId: "c1", categoria: "A", puntos: "10.00" })
    expect(v.permisos.ponderar).toBe(true)
    expect(planConLiberadosPendientes(v.plan!)).toBe(true)
  })
  it("textos de puntos con coma y porcentaje", () => {
    expect(textoXdeY("30.50", "100.00")).toBe("30,50 de 100 puntos")
    expect(porcentaje("25.00", "100.00")).toBe(25)
    expect(porcentaje("1.00", "0.00")).toBe(0)
    expect(porcentaje("150.00", "100.00")).toBe(100)
  })
})

describe("puntos y motivo", () => {
  it("lee coma o punto y valida el rango", () => {
    expect(validarPuntos("12,5")).toMatchObject({ ok: true, centesimas: 1250 })
    expect(validarPuntos("12.55")).toMatchObject({ ok: true, centesimas: 1255 })
    expect(validarPuntos("100")).toMatchObject({ ok: true })
    expect(validarPuntos("0,01").ok).toBe(true)
    expect(validarPuntos("0").ok).toBe(false)
    expect(validarPuntos("100,01").ok).toBe(false)
    expect(validarPuntos("1,234").ok).toBe(false)
    expect(validarPuntos("").ok).toBe(false)
    expect(validarPuntos("-3").ok).toBe(false)
  })
  it("el motivo es obligatorio con calificaciones publicadas (D-272) y de 3 a 2000 caracteres", () => {
    expect(validarMotivo("", true)).toMatch(/obligatorio/)
    expect(validarMotivo("  ", true)).toMatch(/obligatorio/)
    expect(validarMotivo("", false)).toBeNull()
    expect(validarMotivo("ab", false)).toMatch(/al menos 3/)
    expect(validarMotivo("abc", true)).toBeNull()
    expect(validarMotivo("x".repeat(2001), false)).toMatch(/2000/)
    const base = aVistaPlan({ plan: { categorias: [{ id: "c", ponderaciones: [{ id: "p", elemento: { calificacionesPublicadas: true } }, { id: "q", elemento: {} }] }] } }).plan!.categorias[0].ponderaciones
    expect(motivoObligatorio(base[0])).toBe(true)
    expect(motivoObligatorio(base[1])).toBe(false)
  })
  it("al editar, los disponibles incluyen lo que ocupa la propia ponderación", () => {
    const c = aVistaPlan({ plan: { categorias: [{ id: "c", puntos: "40", disponibles: "5.00", ponderaciones: [{ id: "p", categoriaPlanId: "c", puntos: "10.00" }] }] } }).plan!.categorias[0]
    expect(disponiblesParaEditar(c, c.ponderaciones[0])).toBe("15.00")
    expect(disponiblesParaEditar(c, null)).toBe("5.00")
  })
})

describe("cuerpos enviados", () => {
  it("ponderar envía un solo elemento y los puntos como número", () => {
    expect(cuerpoPonderar({ tipo: "actividad", id: "a1" }, "c1", "12,5")).toEqual({ categoriaPlanId: "c1", actividadId: "a1", puntos: 12.5 })
    expect(cuerpoPonderar({ tipo: "evaluacion", id: "e1" }, "c1", "6,67")).toEqual({ categoriaPlanId: "c1", evaluacionId: "e1", puntos: 6.67 })
  })
  it("editar envía solo lo necesario", () => {
    expect(cuerpoEditarPonderacion({ puntos: "8" })).toEqual({ puntos: 8 })
    expect(cuerpoEditarPonderacion({ puntos: "8", categoriaPlanId: "c2", motivo: "  corrección  " })).toEqual({ puntos: 8, categoriaPlanId: "c2", motivo: "corrección" })
    expect(cuerpoEditarPonderacion({ puntos: "8", motivo: "  " })).toEqual({ puntos: 8 })
  })
})

describe("mensajes de error del plan", () => {
  it("excede-categoria y categoria-agotada muestran las cifras con coma", () => {
    expect(mensajeErrorPlan("excede-categoria", "x", { disponibles: "5.50", solicitados: "10.00" })).toBe("La categoría solo tiene 5,50 puntos disponibles y se piden 10.")
    expect(mensajeErrorPlan("categoria-agotada", "x", { puntosCategoria: "40.00" })).toBe("La categoría ya usó sus 40 puntos: no queda nada por asignar.")
    // Sin cifras aparte: se reformatea el mensaje del backend.
    expect(mensajeErrorPlan("excede-categoria", "La categoría solo tiene 5.50 puntos disponibles y se piden 10.00.")).toBe("La categoría solo tiene 5,50 puntos disponibles y se piden 10,00.")
  })
  it("traduce el resto de los códigos y conserva el mensaje del servidor si no los conoce", () => {
    for (const c of ["plantilla-inactiva", "plan-con-ponderaciones", "plan-sin-cambios", "plan-ya-asignado", "sin-plan", "elemento-ya-ponderado", "elemento-invalidado", "ponderacion-retirada", "motivo-obligatorio", "motivo-invalido", "puntos-invalidos", "plan-solo-lectura", "un-solo-elemento", "elemento-ajeno", "categoria-invalida", "sin-cambios"]) {
      expect(mensajeErrorPlan(c, "crudo")).not.toBe("crudo")
    }
    expect(mensajeErrorPlan("raro", "Mensaje del servidor")).toBe("Mensaje del servidor")
  })
})

describe("acciones del plan", () => {
  beforeEach(() => {
    estado.rol = "tutor"
    vi.mocked(api.asignarPlantillaTutor).mockReset().mockResolvedValue(ok)
    vi.mocked(api.asignarPlantillaAdmin).mockReset().mockResolvedValue(ok)
    vi.mocked(api.ponderarElemento).mockReset().mockResolvedValue(ok)
    vi.mocked(api.editarPonderacion).mockReset().mockResolvedValue(ok)
    vi.mocked(api.retirarPonderacion).mockReset().mockResolvedValue(ok)
  })

  it("solo el tutor pondera y solo el administrador asigna por la vía de administración", async () => {
    estado.rol = "admin"
    expect((await ponderarElementoAction("a1", { tipo: "actividad", id: "x1" }, "c1", "5")).ok).toBe(false)
    expect((await asignarPlantillaTutorAction("a1", "t1")).ok).toBe(false)
    expect((await asignarPlantillaAdminAction("a1", "t1")).ok).toBe(true)
    estado.rol = "coordinador"
    expect((await asignarPlantillaAdminAction("a1", "t1")).ok).toBe(false)
    estado.rol = null
    expect((await retirarPonderacionAction("a1", "p1", "")).ok).toBe(false)
    expect(api.ponderarElemento).not.toHaveBeenCalled()
  })

  it("ponderar valida los puntos y envía el cuerpo exacto", async () => {
    expect((await ponderarElementoAction("a1", { tipo: "actividad", id: "x1" }, "c1", "abc")).ok).toBe(false)
    expect(api.ponderarElemento).not.toHaveBeenCalled()
    expect((await ponderarElementoAction("a1", { tipo: "evaluacion", id: "e1" }, "c1", "7,5")).ok).toBe(true)
    expect(api.ponderarElemento).toHaveBeenCalledWith("a1", { categoriaPlanId: "c1", evaluacionId: "e1", puntos: 7.5 })
  })

  it("editar y retirar exigen motivo cuando hay calificaciones publicadas", async () => {
    const e = await editarPonderacionAction("a1", "p1", { puntos: "5", motivo: "" }, true)
    expect(e.ok).toBe(false)
    const r = await retirarPonderacionAction("a1", "p1", "  ", true)
    expect(r.ok).toBe(false)
    expect(api.editarPonderacion).not.toHaveBeenCalled()
    expect(api.retirarPonderacion).not.toHaveBeenCalled()
    expect((await editarPonderacionAction("a1", "p1", { puntos: "5", motivo: "Ajuste acordado" }, true)).ok).toBe(true)
    expect(api.editarPonderacion).toHaveBeenCalledWith("p1", { puntos: 5, motivo: "Ajuste acordado" })
    expect((await retirarPonderacionAction("a1", "p1", "Cambio de plan", true)).ok).toBe(true)
    expect(api.retirarPonderacion).toHaveBeenCalledWith("p1", "Cambio de plan")
  })

  it("sin calificaciones publicadas el motivo es opcional", async () => {
    expect((await retirarPonderacionAction("a1", "p1", "", false)).ok).toBe(true)
    expect(api.retirarPonderacion).toHaveBeenCalledWith("p1", undefined)
  })

  it("rechaza identificadores inválidos", async () => {
    expect((await asignarPlantillaTutorAction("../x", "t1")).ok).toBe(false)
    expect((await retirarPonderacionAction("a1", "p 1", "")).ok).toBe(false)
  })

  it("muestra el mensaje en español del código del backend", async () => {
    vi.mocked(api.ponderarElemento).mockResolvedValue(fallo("excede-categoria", "La categoría solo tiene 5.50 puntos disponibles y se piden 10.00."))
    const r = await ponderarElementoAction("a1", { tipo: "actividad", id: "x1" }, "c1", "10")
    expect(r).toEqual({ ok: false, mensaje: "La categoría solo tiene 5,50 puntos disponibles y se piden 10,00." })
    vi.mocked(api.asignarPlantillaTutor).mockResolvedValue(fallo("plan-con-ponderaciones", "x"))
    expect(await asignarPlantillaTutorAction("a1", "t1")).toEqual({ ok: false, mensaje: expect.stringMatching(/ponderaciones/) })
  })
})

describe("rutas del plan y acceso por rol", () => {
  it("están registradas y como implementadas", () => {
    expect(buscarRuta("/tutor/calificaciones")?.estado).toBe("implementada")
    expect(buscarRuta("/tutor/calificaciones/abc123")?.id).toBe("tutor-calificaciones-asignatura")
    expect(buscarRuta("/calificaciones/asignaturas/abc123")?.id).toBe("calificaciones-asignatura")
    expect(buscarRuta("/tutor/calificaciones/a/b")).toBeUndefined()
    expect(buscarRuta("/calificaciones/asignaturas/a/b")).toBeUndefined()
  })
  it("el tutor entra a su plan, el administrador a la consulta y el coordinador a ninguna (P4)", () => {
    expect(puedeAcceder("/tutor/calificaciones/abc", "tutor")).toBe(true)
    expect(puedeAcceder("/tutor/calificaciones/abc", "admin")).toBe(false)
    expect(puedeAcceder("/tutor/calificaciones/abc", "coordinador")).toBe(false)
    expect(puedeAcceder("/calificaciones/asignaturas/abc", "admin")).toBe(true)
    expect(puedeAcceder("/calificaciones/asignaturas/abc", "tutor")).toBe(false)
    expect(puedeAcceder("/calificaciones/asignaturas/abc", "coordinador")).toBe(false)
  })
})
