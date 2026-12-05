import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ rol: "admin" as string | null }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.rol ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/calificaciones/api", async (original) => ({
  ...(await original<typeof import("@/lib/calificaciones/api")>()),
  cerrarAsignatura: vi.fn(),
  cerrarCurso: vi.fn(),
  reabrirCierre: vi.fn(),
}))

import * as api from "@/lib/calificaciones/api"
import { cerrarAsignaturaAction, cerrarCursoAction, reabrirCierreAction } from "@/lib/calificaciones/actions"
import {
  aCierre,
  aCierreVigente,
  aHistorialCierres,
  aLoteCierres,
  aVistaCalculo,
  asignaturaCongelada,
  congelacionAsignatura,
  cuerpoReapertura,
  etiquetaEstadoElemento,
  fechaCierre,
  fechaHoraCierre,
  YA_HECHO_CIERRE,
  mensajeErrorCierre,
  mensajeErrorPlan,
  nombrePersona,
  validarMotivoReapertura,
} from "@/lib/calificaciones/tipos"
import { mensajeErrorActividad } from "@/lib/actividades/tipos"
import { mensajeErrorEvaluacion } from "@/lib/evaluaciones/tipos"

const ID = "11111111-1111-4111-8111-111111111111"
const ID2 = "22222222-2222-4222-8222-222222222222"
const exito = { ok: true as const, datos: {} }
const persona = { id: ID, nombres: "Lucía", apellidos: "Andrade" }

beforeEach(() => {
  estado.rol = "admin"
  vi.clearAllMocks()
})

describe("adaptadores de cierres con datos nulos o incompletos", () => {
  it("un cierre vacío no rompe y usa valores seguros", () => {
    const c = aCierre(null)
    expect(c).toMatchObject({ id: "", numero: 1, estado: "cerrado", vigente: false, cerradoEn: null, cerradoPor: null, reabiertoPor: null, motivoReapertura: null, notaMinima: "70.00", resultados: [] })
    expect(c.permisos.reabrir).toBe(false)
  })
  it("cierreVigente nulo o sin id es null; con datos conserva permisos", () => {
    expect(aCierreVigente(null)).toBeNull()
    expect(aCierreVigente({})).toBeNull()
    const v = aCierreVigente({ id: ID, numero: 2, estado: "cerrado", cerradoEn: "2026-12-05T15:00:00.000Z", cerradoPor: persona, permisos: { reabrir: true } })
    expect(v).toMatchObject({ numero: 2, estado: "cerrado", permisos: { reabrir: true } })
    expect(nombrePersona(v!.cerradoPor)).toBe("Lucía Andrade")
    expect(nombrePersona(null)).toBe("—")
  })
  it("la vista de cálculo incluye cierreVigente (null por defecto)", () => {
    expect(aVistaCalculo({}).cierreVigente).toBeNull()
    expect(aVistaCalculo({ cierreVigente: { id: ID, numero: 1, estado: "publicado" } }).cierreVigente?.estado).toBe("publicado")
  })
  it("congelada con cerrado o publicado, no con reabierto ni sin cierre", () => {
    expect(asignaturaCongelada(null)).toBe(false)
    expect(asignaturaCongelada(aCierreVigente({ id: ID, estado: "cerrado" }))).toBe(true)
    expect(asignaturaCongelada(aCierreVigente({ id: ID, estado: "publicado" }))).toBe(true)
    expect(asignaturaCongelada(aCierreVigente({ id: ID, estado: "reabierto" }))).toBe(false)
  })
  it("congelación: también sale del historial y, sin ningún dato, es desconocida (I5)", () => {
    const hist = (estado: "cerrado" | "publicado" | "reabierto", vigente = true) => aHistorialCierres({ asignatura: { id: ID }, cierres: [{ id: ID2, numero: 1, estado, vigente }] })
    expect(congelacionAsignatura(null, null, true).estado).toBe("libre")
    expect(congelacionAsignatura(null, null, false).estado).toBe("desconocida")
    expect(congelacionAsignatura(null, hist("cerrado"), false)).toEqual({ estado: "congelada", cierre: "cerrado" })
    expect(congelacionAsignatura(null, hist("publicado"), false)).toEqual({ estado: "congelada", cierre: "publicado" })
    expect(congelacionAsignatura(null, hist("reabierto"), false).estado).toBe("libre")
    expect(congelacionAsignatura(null, hist("cerrado", false), false).estado).toBe("libre")
    expect(congelacionAsignatura(aCierreVigente({ id: ID, estado: "cerrado" }), null, true).estado).toBe("congelada")
    expect(congelacionAsignatura(aCierreVigente({ id: ID, estado: "reabierto" }), hist("reabierto"), true).estado).toBe("libre")
  })
  it("resultados: nota nula, estudiante ausente y aprobado desconocido", () => {
    const c = aCierre({ id: ID, numero: 1, resultados: [{ matriculaId: ID2, estudiante: { nombres: "Ana", apellidos: "Mora", correo: "a@x.example" }, notaFinal: "84.40", aprobado: true }, { notaFinal: null }] })
    expect(c.resultados[0]).toMatchObject({ notaFinal: "84.40", aprobado: true, apellidos: "Mora" })
    expect(c.resultados[1]).toMatchObject({ notaFinal: null, aprobado: null, nombres: "" })
  })
})

describe("historial de cierres", () => {
  it("se ordena de la versión más reciente a la primera", () => {
    const h = aHistorialCierres({ asignatura: { id: ID, nombre: "Estadística" }, cierres: [{ id: "a", numero: 1 }, { id: "c", numero: 3 }, { id: "b", numero: 2 }] })
    expect(h.cierres.map((c) => c.numero)).toEqual([3, 2, 1])
    expect(aHistorialCierres(null).cierres).toEqual([])
  })
})

describe("cierre en lote", () => {
  it("separa cerradas y no cerradas con sus motivos", () => {
    const l = aLoteCierres({
      cursoId: ID,
      curso: "Curso A",
      cerradas: 1,
      noCerradas: 1,
      resultados: [
        { asignaturaId: ID, asignatura: "Matemática", estado: "cerrado", cierre: { id: ID2, numero: 2 } },
        { asignaturaId: ID2, asignatura: "Lectura", estado: "no-cerrado", error: "no-se-puede-cerrar", mensaje: "x", motivos: [{ codigo: "plan-incompleto", texto: "Plan incompleto", cantidad: null, elementos: [] }] },
      ],
    })
    expect(l.resultados[0]).toMatchObject({ estado: "cerrado", numero: 2 })
    const r = l.resultados[1]
    expect(r.estado).toBe("no-cerrado")
    if (r.estado === "no-cerrado") {
      expect(r.motivos[0].codigo).toBe("plan-incompleto")
      expect(r.mensaje).toBe(mensajeErrorCierre("no-se-puede-cerrar", ""))
    }
  })
  it("una asignatura «ya cerrada» conserva el código para mostrarla con tono neutro", () => {
    const l = aLoteCierres({
      cursoId: ID,
      curso: "A",
      resultados: [
        { asignaturaId: ID, asignatura: "M", estado: "no-cerrado", error: "ya-cerrada", mensaje: "x" },
        { asignaturaId: ID2, asignatura: "L", estado: "no-cerrado", error: "asignatura-cerrada", mensaje: "x" },
        { asignaturaId: "3", asignatura: "R", estado: "no-cerrado", error: "no-se-puede-cerrar", mensaje: "x", motivos: [] },
      ],
    })
    expect(l.resultados.map((r) => (r.estado === "no-cerrado" ? YA_HECHO_CIERRE.includes(r.codigo) : null))).toEqual([true, true, false])
  })
  it("sin datos devuelve ceros", () => {
    expect(aLoteCierres(null)).toMatchObject({ cerradas: 0, noCerradas: 0, resultados: [] })
  })
})

describe("motivo de la reapertura", () => {
  it("es obligatorio y va de 3 a 2000", () => {
    expect(validarMotivoReapertura("")).toMatch(/Escribe el motivo/)
    expect(validarMotivoReapertura("   ")).toMatch(/Escribe el motivo/)
    expect(validarMotivoReapertura("ab")).toMatch(/al menos 3/)
    expect(validarMotivoReapertura("abc")).toBeNull()
    expect(validarMotivoReapertura("a".repeat(2000))).toBeNull()
    expect(validarMotivoReapertura("a".repeat(2001))).toMatch(/hasta 2000/)
  })
  it("el cuerpo enviado lleva solo el motivo recortado", () => {
    expect(cuerpoReapertura("  Error en la nota  ")).toEqual({ motivo: "Error en la nota" })
  })
})

describe("mensajes", () => {
  it.each(["no-se-puede-cerrar", "ya-cerrada", "cierre-publicado", "cierre-no-vigente", "motivo-obligatorio", "motivo-invalido", "asignatura-cerrada"])("%s tiene mensaje en español", (c) => {
    expect(mensajeErrorCierre(c, "RESPALDO")).not.toBe("RESPALDO")
  })
  it("un código desconocido usa el mensaje del backend", () => {
    expect(mensajeErrorCierre("raro", "Dato 12.50")).toBe("Dato 12,50")
  })
  it("asignatura-cerrada se explica en plan, actividades y evaluaciones", () => {
    for (const m of [mensajeErrorPlan("asignatura-cerrada", "RESPALDO"), mensajeErrorActividad("asignatura-cerrada", "RESPALDO"), mensajeErrorEvaluacion("asignatura-cerrada", "RESPALDO")]) {
      expect(m).toMatch(/cerradas/)
      expect(m).not.toBe("RESPALDO")
    }
  })
  it("fechas DD/MM/AAAA en hora de Ecuador", () => {
    expect(fechaCierre("2026-12-06T03:00:00.000Z")).toBe("05/12/2026")
    expect(fechaCierre(null)).toBe("—")
    expect(fechaCierre("no es fecha")).toBe("—")
  })
  it("fecha con hora HH:mm en hora de Ecuador", () => {
    expect(fechaHoraCierre("2026-12-06T03:05:00.000Z")).toBe("05/12/2026 22:05")
    expect(fechaHoraCierre("2026-12-05T05:00:00.000Z")).toBe("05/12/2026 00:00")
    expect(fechaHoraCierre(null)).toBe("—")
    expect(fechaHoraCierre("no es fecha")).toBe("—")
  })
  it("el estado del elemento ponderado va en español", () => {
    expect(etiquetaEstadoElemento("borrador")).toBe("Borrador")
    expect(etiquetaEstadoElemento("publicada")).toBe("Publicada")
    expect(etiquetaEstadoElemento("otro")).toBe("otro")
  })
})

describe("acciones de cierre: solo administrador", () => {
  it.each(["tutor", "coordinador", "estudiante", null])("rechaza el rol %s sin llamar al backend", async (rol) => {
    estado.rol = rol
    expect((await cerrarAsignaturaAction(ID)).ok).toBe(false)
    expect((await cerrarCursoAction(ID)).ok).toBe(false)
    expect((await reabrirCierreAction(ID, ID2, "motivo válido")).ok).toBe(false)
    expect(api.cerrarAsignatura).not.toHaveBeenCalled()
    expect(api.cerrarCurso).not.toHaveBeenCalled()
    expect(api.reabrirCierre).not.toHaveBeenCalled()
  })
  it("cerrar llama al backend con el id", async () => {
    vi.mocked(api.cerrarAsignatura).mockResolvedValue(exito)
    expect(await cerrarAsignaturaAction(ID)).toEqual({ ok: true })
    expect(api.cerrarAsignatura).toHaveBeenCalledWith(ID)
  })
  it("no-se-puede-cerrar devuelve los motivos", async () => {
    vi.mocked(api.cerrarAsignatura).mockResolvedValue({ ok: false, estado: 409, error: "no-se-puede-cerrar", mensaje: "x", motivos: [{ codigo: "estudiantes-sin-nota", texto: "Hay estudiantes sin nota", cantidad: 2, elementos: [] }] })
    const r = await cerrarAsignaturaAction(ID)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.mensaje).toMatch(/todavía no se puede cerrar/)
      expect(r.motivos?.[0]).toMatchObject({ codigo: "estudiantes-sin-nota", cantidad: 2 })
    }
  })
  it("ya-cerrada se explica", async () => {
    vi.mocked(api.cerrarAsignatura).mockResolvedValue({ ok: false, estado: 409, error: "ya-cerrada", mensaje: "x" })
    expect(await cerrarAsignaturaAction(ID)).toEqual({ ok: false, mensaje: mensajeErrorCierre("ya-cerrada", "") })
  })
  it("el id no válido no llega al backend", async () => {
    expect((await cerrarAsignaturaAction("../x")).ok).toBe(false)
    expect((await cerrarCursoAction("")).ok).toBe(false)
    expect(api.cerrarAsignatura).not.toHaveBeenCalled()
  })
  it("cerrar el curso devuelve el lote adaptado", async () => {
    vi.mocked(api.cerrarCurso).mockResolvedValue({ ok: true, datos: aLoteCierres({ cursoId: ID, curso: "A", cerradas: 1, noCerradas: 0, resultados: [{ asignaturaId: ID, asignatura: "M", estado: "cerrado", cierre: { id: ID2, numero: 1 } }] }) })
    const r = await cerrarCursoAction(ID)
    expect(r.ok && r.lote.cerradas).toBe(1)
    expect(api.cerrarCurso).toHaveBeenCalledWith(ID)
  })
  it("reabrir valida el motivo antes de llamar y envía el cuerpo exacto", async () => {
    expect((await reabrirCierreAction(ID, ID2, "ab")).ok).toBe(false)
    expect(api.reabrirCierre).not.toHaveBeenCalled()
    vi.mocked(api.reabrirCierre).mockResolvedValue(exito)
    expect(await reabrirCierreAction(ID, ID2, "  Nota mal registrada ")).toEqual({ ok: true })
    expect(api.reabrirCierre).toHaveBeenCalledWith(ID2, { motivo: "Nota mal registrada" })
  })
  it("reabrir con cierre publicado o no vigente muestra el mensaje", async () => {
    vi.mocked(api.reabrirCierre).mockResolvedValue({ ok: false, estado: 409, error: "cierre-publicado", mensaje: "x" })
    expect(await reabrirCierreAction(ID, ID2, "motivo ok")).toEqual({ ok: false, mensaje: mensajeErrorCierre("cierre-publicado", "") })
    vi.mocked(api.reabrirCierre).mockResolvedValue({ ok: false, estado: 409, error: "cierre-no-vigente", mensaje: "x" })
    expect(await reabrirCierreAction(ID, ID2, "motivo ok")).toEqual({ ok: false, mensaje: mensajeErrorCierre("cierre-no-vigente", "") })
  })
})
