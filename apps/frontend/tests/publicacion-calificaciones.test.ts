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
import { aLotePublicaciones, aMisCalificaciones, avisoSoloLecturaCierre, aCierreVigente, mensajeErrorCierre, puedePublicar, YA_HECHO_PUBLICACION, textoNota, textoPromedioPendiente, textoResultadoCurso, urlReporteFinal } from "@/lib/calificaciones/tipos"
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
    expect(c).toMatchObject({ soloLectura: false, promedioCurso: null, aprobadoCurso: null, reporteFinalDisponible: false, asignaturas: [], pendientes: [] })
  })
  it("aprobado, no aprobado, pendientes y promedio pendiente cuando falta una asignatura (D-418)", () => {
    const v = aMisCalificaciones({
      cursos: [
        {
          id: ID,
          nombre: "Curso A",
          estado: "finalizado",
          estadoEtiqueta: "Finalizado",
          matriculaId: ID2,
          soloLectura: true,
          promedioCurso: null,
          aprobadoCurso: true,
          motivo: "asignaturas-sin-publicar",
          asignaturasPublicadas: 2,
          asignaturasTotal: 3,
          reporteFinalDisponible: true,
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
    // Sin promedio no hay resultado ni reporte, aunque el servidor enviara otra cosa.
    expect(c).toMatchObject({ promedioCurso: null, aprobadoCurso: null, reporteFinalDisponible: false, asignaturasPublicadas: 2, asignaturasTotal: 3 })
    expect(c.asignaturas[0]).toMatchObject({ numero: 2, aprobado: true, notaFinal: "84.40" })
    expect(textoNota(c.asignaturas[0].notaFinal)).toBe("84,40")
    expect(textoNota(c.asignaturas[0].detalle[0].aporte)).toBe("48,30")
    expect(c.asignaturas[0].detalle[1]).toMatchObject({ nota: null, puntos: null })
    expect(c.asignaturas[1]).toMatchObject({ aprobado: false, notaMinima: "70.00", publicadoEn: null, detalle: [] })
    expect(c.pendientes[0].estado).toBe("Pendiente de publicación")
    expect(textoPromedioPendiente(2, 3)).toBe("Disponible cuando se publiquen todas las asignaturas (2 de 3)")
    expect(textoPromedioPendiente(0, 0)).not.toMatch(/0 de 0/)
  })
  it("con todos los cierres publicados trae promedio, resultado en texto y reporte disponible", () => {
    const c = aMisCalificaciones({ cursos: [{ id: ID, matriculaId: ID2, promedioCurso: "82.50", aprobadoCurso: false, motivo: null, asignaturasPublicadas: 2, asignaturasTotal: 2, reporteFinalDisponible: true }] }).cursos[0]
    expect(c).toMatchObject({ promedioCurso: "82.50", aprobadoCurso: false, reporteFinalDisponible: true })
    expect(textoNota(c.promedioCurso)).toBe("82,50")
    expect(textoResultadoCurso(false)).toBe("No aprobado")
    expect(textoResultadoCurso(true)).toBe("Aprobado")
    expect(urlReporteFinal("a/b")).toBe("/descargas/mi-curso/a%2Fb/reporte-final")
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
