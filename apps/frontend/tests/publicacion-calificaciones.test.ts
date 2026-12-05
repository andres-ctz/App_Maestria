import { beforeEach, describe, expect, it, vi } from "vitest"
import { existsSync } from "node:fs"
import { join } from "node:path"

const estado = vi.hoisted(() => ({ rol: "admin" as string | null }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.rol ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/calificaciones/api", async (original) => ({
  ...(await original<typeof import("@/lib/calificaciones/api")>()),
  publicarCierre: vi.fn(),
  publicarCurso: vi.fn(),
}))

import * as api from "@/lib/calificaciones/api"
import { publicarCierreAction, publicarCursoAction } from "@/lib/calificaciones/actions"
import { aLotePublicaciones, aMisCalificaciones, avisoSoloLecturaCierre, aCierreVigente, mensajeErrorCierre, puedePublicar, YA_HECHO_PUBLICACION, textoNota, TEXTO_PROMEDIO_PENDIENTE } from "@/lib/calificaciones/tipos"
import { buscarRuta } from "@/lib/modules"
import { puedeAcceder } from "@/lib/access"

const ID = "11111111-1111-4111-8111-111111111111"
const ID2 = "22222222-2222-4222-8222-222222222222"
const matriculado = { situacion: { tienePostulaciones: false, tieneMatricula: true } }

beforeEach(() => {
  estado.rol = "admin"
  vi.clearAllMocks()
})

describe("adaptador de la vista del estudiante", () => {
  it("datos nulos o vacíos no rompen", () => {
    expect(aMisCalificaciones(null)).toEqual({ cursos: [] })
    const c = aMisCalificaciones({ cursos: [{}] }).cursos[0]
    expect(c).toMatchObject({ soloLectura: false, promedioPendiente: true, asignaturas: [], pendientes: [] })
  })
  it("aprobado, no aprobado, pendientes y promedio pendiente (sin calcular)", () => {
    const v = aMisCalificaciones({
      cursos: [
        {
          id: ID,
          nombre: "Curso A",
          estado: "finalizado",
          estadoEtiqueta: "Finalizado",
          matriculaId: ID2,
          soloLectura: true,
          promedioCurso: 99,
          motivo: "pendiente-definicion-institucional",
          asignaturas: [
            { asignaturaId: ID, asignatura: "Matemática", cierre: { numero: 2, publicadoEn: "2026-12-06T03:00:00.000Z" }, notaFinal: "84.40", aprobado: true, notaMinima: "70.00", detalle: [{ titulo: "Tarea 1", tipo: "actividad", categoria: "Tareas", puntos: "60.00", nota: "80.50", aporte: "48.3000" }, { titulo: "x" }] },
            { asignaturaId: ID2, asignatura: "Lectura", cierre: null, notaFinal: "55.5", aprobado: false, notaMinima: null, detalle: null },
          ],
          pendientes: [{ asignaturaId: "3", asignatura: "Redacción", estado: "Pendiente de publicación" }],
        },
      ],
    })
    const c = v.cursos[0]
    expect(c.soloLectura).toBe(true)
    expect(c.promedioPendiente).toBe(true)
    expect(JSON.stringify(c)).not.toContain("99")
    expect(c.asignaturas[0]).toMatchObject({ numero: 2, aprobado: true, notaFinal: "84.40" })
    expect(textoNota(c.asignaturas[0].notaFinal)).toBe("84,40")
    expect(textoNota(c.asignaturas[0].detalle[0].aporte)).toBe("48,30")
    expect(c.asignaturas[0].detalle[1]).toMatchObject({ nota: null, puntos: null })
    expect(c.asignaturas[1]).toMatchObject({ aprobado: false, notaMinima: "70.00", publicadoEn: null, detalle: [] })
    expect(c.pendientes[0].estado).toBe("Pendiente de publicación")
    expect(TEXTO_PROMEDIO_PENDIENTE).toMatch(/pendiente de definición institucional/)
  })
})

describe("lote de publicación", () => {
  it("separa publicadas y no publicadas con su mensaje", () => {
    const l = aLotePublicaciones({
      cursoId: ID,
      curso: "Curso A",
      publicadas: 1,
      noPublicadas: 1,
      resultados: [
        { asignaturaId: ID, asignatura: "Matemática", estado: "publicado", cierre: { id: ID2, numero: 1 } },
        { asignaturaId: ID2, asignatura: "Lectura", estado: "no-publicado", error: "cierre-no-vigente", mensaje: "x" },
      ],
    })
    expect(l.resultados[0]).toMatchObject({ estado: "publicado", numero: 1 })
    expect(l.resultados[1]).toMatchObject({ estado: "no-publicado", mensaje: mensajeErrorCierre("cierre-no-vigente", "") })
    expect(aLotePublicaciones(null)).toMatchObject({ publicadas: 0, noPublicadas: 0, resultados: [] })
  })
  it("una asignatura «ya publicada» conserva el código para mostrarla con tono neutro, sin tratarla como fallo", () => {
    const l = aLotePublicaciones({
      cursoId: ID,
      curso: "Curso A",
      resultados: [
        { asignaturaId: ID, asignatura: "Matemática", estado: "no-publicado", error: "ya-publicado", mensaje: "x" },
        { asignaturaId: ID2, asignatura: "Lectura", estado: "no-publicado", error: "cierre-no-vigente", mensaje: "x" },
      ],
    })
    const codigos = l.resultados.map((r) => (r.estado === "no-publicado" ? YA_HECHO_PUBLICACION.includes(r.codigo) : null))
    expect(codigos).toEqual([true, false])
  })
  it("ya-publicado y cierre-no-vigente tienen mensaje en español", () => {
    for (const c of ["ya-publicado", "cierre-no-vigente"]) expect(mensajeErrorCierre(c, "RESPALDO")).not.toBe("RESPALDO")
  })
})

describe("solo lectura del tutor", () => {
  it("dice «publicadas» con el cierre publicado y «cerradas» con el cerrado", () => {
    expect(avisoSoloLecturaCierre(aCierreVigente({ id: ID, estado: "publicado" }))).toMatch(/publicadas/)
    expect(avisoSoloLecturaCierre(aCierreVigente({ id: ID, estado: "cerrado" }))).toMatch(/cerradas/)
    expect(puedePublicar(aCierreVigente({ id: ID, estado: "cerrado" }))).toBe(true)
    expect(puedePublicar(aCierreVigente({ id: ID, estado: "publicado" }))).toBe(false)
    expect(puedePublicar(null)).toBe(false)
  })
})

describe("acciones de publicar: solo administrador", () => {
  it.each(["tutor", "coordinador", "postulante", null])("%s no publica", async (rol) => {
    estado.rol = rol
    expect(await publicarCierreAction(ID, ID2)).toEqual({ ok: false, mensaje: "Tu sesión no tiene permiso para esta operación." })
    expect((await publicarCursoAction(ID)).ok).toBe(false)
    expect(api.publicarCierre).not.toHaveBeenCalled()
    expect(api.publicarCurso).not.toHaveBeenCalled()
  })
  it("el administrador publica y los errores salen en español", async () => {
    vi.mocked(api.publicarCierre).mockResolvedValueOnce({ ok: true, datos: {} })
    expect(await publicarCierreAction(ID, ID2)).toEqual({ ok: true })
    vi.mocked(api.publicarCierre).mockResolvedValueOnce({ ok: false, estado: 409, error: "ya-publicado", mensaje: "x" })
    expect(await publicarCierreAction(ID, ID2)).toEqual({ ok: false, mensaje: mensajeErrorCierre("ya-publicado", "") })
  })
  it("rechaza identificadores inválidos sin llamar al backend", async () => {
    expect((await publicarCierreAction("../x", ID2)).ok).toBe(false)
    expect((await publicarCursoAction("../x")).ok).toBe(false)
    expect(api.publicarCierre).not.toHaveBeenCalled()
  })
  it("el lote devuelve el resultado por asignatura", async () => {
    vi.mocked(api.publicarCurso).mockResolvedValueOnce({ ok: true, datos: aLotePublicaciones({ cursoId: ID, curso: "A", resultados: [{ asignaturaId: ID, asignatura: "M", estado: "publicado", cierre: { numero: 1 } }] }) })
    const r = await publicarCursoAction(ID)
    expect(r.ok && r.lote.publicadas).toBe(1)
  })
})

describe("registro de /estudiante/calificaciones", () => {
  it("está implementada, requiere matrícula y tiene página", () => {
    const r = buscarRuta("/estudiante/calificaciones")
    expect(r?.estado).toBe("implementada")
    expect(r?.requiere).toBe("matricula")
    expect(existsSync(join(process.cwd(), "app", "(app)", "estudiante", "calificaciones", "page.tsx"))).toBe(true)
    expect(puedeAcceder("/estudiante/calificaciones", "postulante", matriculado)).toBe(true)
    expect(puedeAcceder("/estudiante/calificaciones", "tutor")).toBe(false)
    expect(puedeAcceder("/estudiante/calificaciones", "coordinador")).toBe(false)
    expect(puedeAcceder("/estudiante/calificaciones", "admin")).toBe(false)
  })
})
