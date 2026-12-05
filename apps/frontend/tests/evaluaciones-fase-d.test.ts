import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ rol: "tutor" as string | null }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.rol ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/actividades/plazos-api", () => ({
  solicitarPlazo: vi.fn(),
  cancelarSolicitudPlazo: vi.fn(),
  concederPlazo: vi.fn(),
  aprobarSolicitudPlazo: vi.fn(),
  rechazarSolicitudPlazo: vi.fn(),
  solicitarPlazoEvaluacion: vi.fn(),
  concederPlazoEvaluacion: vi.fn(),
}))
vi.mock("@/lib/evaluaciones/api", async (importar) => ({
  ...(await importar<typeof import("@/lib/evaluaciones/api")>()),
  crearEvaluacion: vi.fn(),
  invalidarEvaluacion: vi.fn(),
}))

import * as plazosApi from "@/lib/actividades/plazos-api"
import { concederPlazoEvaluacionAction, solicitarPlazoEvaluacionAction, solicitarPlazoAction } from "@/lib/actividades/plazos-actions"
import {
  CODIGOS_PLAZO,
  aPlazosDeEvaluacion,
  aSolicitudPlazo,
  etiquetaTipoPlazo,
  mensajeErrorPlazo,
  textoPlazoSolicitud,
  tituloDeSolicitud,
  validarSolicitudPlazo,
  validarSolicitudPlazoEvaluacion,
  type DatosSolicitudPlazo,
  type PlazosDeEvaluacionApi,
  type SolicitudPlazoApi,
} from "@/lib/actividades/plazos"
import * as evalApi from "@/lib/evaluaciones/api"
import { crearEvaluacionAction, invalidarEvaluacionAction } from "@/lib/evaluaciones/actions"
import { contarSinRendir, puedeRegistrarNoRendida, textoBloqueoPublicacion } from "@/lib/evaluaciones/calificacion"
import {
  CODIGOS_EVALUACION,
  aCalificacionesDeEvaluacion,
  aEvaluacionEstudiante,
  aEvaluacionTutor,
  aMisEvaluaciones,
  etiquetaOrigenFin,
  mensajeErrorEvaluacion,
  textoMotivoSinInicio,
  validarMotivoInvalidacion,
  type CalificacionesDeEvaluacionApi,
  type DatosEvaluacion,
  type EvaluacionEstudianteApi,
  type EvaluacionTutorApi,
  type MisEvaluacionesApi,
} from "@/lib/evaluaciones/tipos"

const como = <T>(x: unknown) => x as T
const AHORA = new Date("2026-12-03T15:00:00.000Z") // 10:00 en Ecuador
const ok = { ok: true as const, datos: { solicitud: como<SolicitudPlazoApi>({}), avisos: ["Ana Pérez ya tiene «No rendida» en borrador."] } }

beforeEach(() => {
  estado.rol = "tutor"
  vi.clearAllMocks()
})

describe("plazos de evaluación: validación", () => {
  const base: DatosSolicitudPlazo = { tipo: "tiempo", alcance: "seleccionados", matriculaIds: ["m1"], minutosAdicionales: 30, motivo: "Conexión caída" }
  const valida = (d: unknown, vigente: string | null = "2026-12-05T23:59", minutos = 0) => validarSolicitudPlazoEvaluacion(d, vigente, minutos, AHORA)

  it("«Más tiempo»: minutos de 1 a 480, solo seleccionados y sin fecha", () => {
    expect(valida(base)).toBeNull()
    expect(valida({ ...base, minutosAdicionales: 0 })).toMatch(/de 1 a 480/)
    expect(valida({ ...base, minutosAdicionales: 481 })).toMatch(/de 1 a 480/)
    expect(valida({ ...base, minutosAdicionales: 1.5 })).toMatch(/de 1 a 480/)
    expect(valida({ ...base, minutosAdicionales: Number.NaN })).toMatch(/de 1 a 480/)
    expect(valida({ ...base, minutosAdicionales: 480 })).toBeNull()
    expect(valida({ ...base, alcance: "todos", matriculaIds: undefined })).toMatch(/solo para estudiantes seleccionados/)
    expect(valida({ ...base, nuevaFecha: "2026-12-12T23:59" })).toMatch(/no lleva fecha/)
    expect(valida({ ...base, matriculaIds: [] })).toBe("Elige al menos un estudiante.")
  })

  it("«Más tiempo» debe superar lo que ya tienen los elegidos (nada se acorta)", () => {
    expect(valida({ ...base, minutosAdicionales: 30 }, null, 30)).toMatch(/Los minutos deben superar/)
    expect(valida({ ...base, minutosAdicionales: 31 }, null, 30)).toBeNull()
  })

  it("extensión y reapertura llevan fecha futura y posterior al cierre; sin grupos ni minutos", () => {
    const ext: DatosSolicitudPlazo = { tipo: "extension", alcance: "seleccionados", matriculaIds: ["m1"], nuevaFecha: "2026-12-12T23:59", motivo: "Conexión caída" }
    expect(valida(ext)).toBeNull()
    expect(valida({ ...ext, nuevaFecha: "2026-12-05T23:59" })).toMatch(/posterior al cierre vigente/)
    expect(valida({ ...ext, nuevaFecha: "2026-12-03T09:00" })).toMatch(/posterior a este momento/)
    expect(valida({ ...ext, nuevaFecha: undefined })).toMatch(/Elige la nueva fecha/)
    expect(valida({ ...ext, alcance: "todos", matriculaIds: undefined })).toMatch(/Una extensión es solo/)
    expect(valida({ ...ext, tipo: "reapertura", alcance: "todos", matriculaIds: undefined })).toBeNull()
    expect(valida({ ...ext, grupoIds: ["g1"] })).toMatch(/no tienen grupos/)
    expect(valida({ ...ext, minutosAdicionales: 10 })).toMatch(/solo de «Más tiempo»/)
    expect(valida({ ...ext, motivo: "ab" })).toMatch(/Escribe el motivo/)
  })

  it("el formulario de actividades sigue igual: no admite «Más tiempo»", () => {
    expect(validarSolicitudPlazo({ tipo: "tiempo", alcance: "seleccionados", matriculaIds: ["m1"], minutosAdicionales: 30, motivo: "Conexión" }, "individual", null, AHORA)).toMatch(/extensión o una reapertura/)
    expect(validarSolicitudPlazo({ tipo: "extension", alcance: "seleccionados", matriculaIds: ["m1"], nuevaFecha: "2026-12-12T23:59", motivo: "Conexión" }, "individual", "2026-12-05T23:59", AHORA)).toBeNull()
  })
})

describe("acciones de plazos de evaluación", () => {
  it("el tutor solicita «Más tiempo»: el cuerpo lleva minutos y no fecha, y se devuelven los avisos", async () => {
    vi.mocked(plazosApi.solicitarPlazoEvaluacion).mockResolvedValue(ok as never)
    const r = await solicitarPlazoEvaluacionAction("e1", { tipo: "tiempo", alcance: "seleccionados", matriculaIds: ["m1"], minutosAdicionales: 45, motivo: "  Conexión caída " })
    expect(r).toEqual({ ok: true, avisos: ok.datos.avisos })
    expect(vi.mocked(plazosApi.solicitarPlazoEvaluacion).mock.calls[0]).toEqual(["e1", { tipo: "tiempo", alcance: "seleccionados", matriculaIds: ["m1"], minutosAdicionales: 45, motivo: "Conexión caída" }])
    expect(plazosApi.solicitarPlazo).not.toHaveBeenCalled()
  })

  it("una extensión envía la fecha y la gestión concede por su ruta", async () => {
    estado.rol = "coordinador"
    vi.mocked(plazosApi.concederPlazoEvaluacion).mockResolvedValue({ ok: true, datos: { solicitud: como(null), avisos: [] } } as never)
    expect(await concederPlazoEvaluacionAction("e1", { tipo: "extension", alcance: "seleccionados", matriculaIds: ["m1"], nuevaFecha: "2099-12-12T23:59", motivo: "Conexión" })).toEqual({ ok: true, avisos: [] })
    expect(vi.mocked(plazosApi.concederPlazoEvaluacion).mock.calls[0]?.[1]).toEqual({ tipo: "extension", alcance: "seleccionados", matriculaIds: ["m1"], nuevaFecha: "2099-12-12T23:59", motivo: "Conexión" })
  })

  it("solo el tutor solicita y solo la gestión concede; no se envía algo inválido", async () => {
    const datos: DatosSolicitudPlazo = { tipo: "tiempo", alcance: "seleccionados", matriculaIds: ["m1"], minutosAdicionales: 30, motivo: "Conexión" }
    estado.rol = "admin"
    expect(await solicitarPlazoEvaluacionAction("e1", datos)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/permiso/) })
    estado.rol = "tutor"
    expect(await concederPlazoEvaluacionAction("e1", datos)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/permiso/) })
    expect(await solicitarPlazoEvaluacionAction("e1", { ...datos, minutosAdicionales: 999 })).toMatchObject({ ok: false, mensaje: expect.stringMatching(/de 1 a 480/) })
    expect(await solicitarPlazoEvaluacionAction("../x", datos)).toMatchObject({ ok: false })
    expect(plazosApi.solicitarPlazoEvaluacion).not.toHaveBeenCalled()
    expect(plazosApi.concederPlazoEvaluacion).not.toHaveBeenCalled()
  })

  it("las actividades siguen enviando su cuerpo con fecha", async () => {
    vi.mocked(plazosApi.solicitarPlazo).mockResolvedValue(ok as never)
    await solicitarPlazoAction("a1", { tipo: "extension", alcance: "seleccionados", matriculaIds: ["m1"], nuevaFecha: "2099-12-12T23:59", motivo: "Conexión" })
    expect(vi.mocked(plazosApi.solicitarPlazo).mock.calls[0]?.[1]).toEqual({ tipo: "extension", alcance: "seleccionados", matriculaIds: ["m1"], nuevaFecha: "2099-12-12T23:59", motivo: "Conexión" })
  })
})

describe("adaptadores y etiquetas de plazos de evaluación", () => {
  const fecha = (local: string, texto: string) => ({ iso: `${local}:00.000Z`, texto, local })

  it("una solicitud con actividad o evaluación nulas y minutos se adapta sin romper", () => {
    const s = aSolicitudPlazo(como<SolicitudPlazoApi>({ id: "s1", tipo: "tiempo", evaluacion: { id: "e1", titulo: "Parcial 1", asignaturaId: "as1" }, minutosAdicionales: 30, destinatarios: null }))
    expect(s).toMatchObject({ actividad: null, nuevaFecha: null, minutosAdicionales: 30, destinatarios: [] })
    expect(tituloDeSolicitud(s)).toBe("Parcial 1")
    expect(textoPlazoSolicitud(s)).toBe("30 min más")
    const a = aSolicitudPlazo(como<SolicitudPlazoApi>({ id: "s2", tipo: "extension", actividad: { id: "a1", titulo: "Ensayo", asignaturaId: "as1", modalidad: "individual" }, nuevaFecha: fecha("2026-12-12T23:59", "12/12/2026 23:59") }))
    expect(a).toMatchObject({ evaluacion: null, minutosAdicionales: null })
    expect(textoPlazoSolicitud(a)).toBe("Hasta el 12/12/2026 23:59")
    expect(tituloDeSolicitud(a)).toBe("Ensayo")
  })

  it("los plazos de la evaluación llegan con valores por defecto", () => {
    const p = aPlazosDeEvaluacion(como<PlazosDeEvaluacionApi>({ evaluacion: {}, curso: {}, permisos: undefined, solicitudes: null, sujetos: [{ nombre: "Ana" }] }))
    expect(p).toMatchObject({ permisos: { solicitar: false, resolver: false, conceder: false }, aviso: null, notaTiempo: null, solicitudes: [] })
    expect(p.sujetos[0]?.minutosAdicionales).toBe(0)
    expect(aPlazosDeEvaluacion(como<PlazosDeEvaluacionApi>({ evaluacion: {}, permisos: {}, notaTiempo: "D-261" })).notaTiempo).toBe("D-261")
  })

  it("«Más tiempo» tiene etiqueta y los códigos nuevos tienen mensaje propio", () => {
    expect(etiquetaTipoPlazo.tiempo).toBe("Más tiempo")
    for (const c of ["minutos-no-superiores", "minutos-invalidos", "minutos-no-admitidos", "fecha-no-admitida", "evaluacion-no-visible", "evaluacion-invalidada", "fecha-no-posterior", "fecha-pasada", "fecha-invalida", "alcance-invalido", "destinatarios-invalidos", "calificaciones-publicadas", "plazos-solo-lectura", "solicitud-resuelta", "autoaprobacion"]) {
      expect(CODIGOS_PLAZO, c).toContain(c)
      expect(mensajeErrorPlazo(c, "x"), c).not.toBe("x")
    }
    for (const c of ["solicitudes-plazo-pendientes", "plazos-individuales-abiertos", "plazo-abierto", "evaluacion-invalidada", "sustituta-invalida", "ya-tiene-sustituta", "evaluacion-no-invalidada", "evaluacion-no-visible", "calificaciones-publicadas"]) {
      expect(CODIGOS_EVALUACION, c).toContain(c)
      expect(mensajeErrorEvaluacion(c, "x"), c).not.toBe("x")
    }
  })
})

describe("invalidar y sustituta", () => {
  it("el motivo es obligatorio (de 3 a 2000 caracteres)", async () => {
    expect(validarMotivoInvalidacion("")).toMatch(/Escribe el motivo/)
    expect(validarMotivoInvalidacion("  ab ")).toMatch(/Escribe el motivo/)
    expect(validarMotivoInvalidacion("x".repeat(2001))).toMatch(/Escribe el motivo/)
    expect(validarMotivoInvalidacion("Error en la clave")).toBeNull()
    expect(await invalidarEvaluacionAction("e1", "  ")).toMatchObject({ ok: false, mensaje: expect.stringMatching(/motivo/) })
    expect(evalApi.invalidarEvaluacion).not.toHaveBeenCalled()
  })

  it("solo el tutor invalida; envía el motivo recortado", async () => {
    vi.mocked(evalApi.invalidarEvaluacion).mockResolvedValue({ ok: true, datos: {} } as never)
    estado.rol = "coordinador"
    expect(await invalidarEvaluacionAction("e1", "Error en la clave")).toMatchObject({ ok: false, mensaje: expect.stringMatching(/permiso/) })
    estado.rol = "tutor"
    expect(await invalidarEvaluacionAction("e1", "  Error en la clave ")).toEqual({ ok: true })
    expect(vi.mocked(evalApi.invalidarEvaluacion).mock.calls).toEqual([["e1", "Error en la clave"]])
    expect(await invalidarEvaluacionAction("../x", "Error en la clave")).toMatchObject({ ok: false })
  })

  it("traduce el error de una evaluación ya invalidada", async () => {
    vi.mocked(evalApi.invalidarEvaluacion).mockResolvedValue({ ok: false, estado: 409, error: "evaluacion-invalidada", mensaje: "x" } as never)
    expect(await invalidarEvaluacionAction("e1", "Error en la clave")).toEqual({ ok: false, mensaje: mensajeErrorEvaluacion("evaluacion-invalidada", "x") })
  })

  it("crear la sustituta envía sustituyeAId; sin él, el cuerpo no lo lleva", async () => {
    vi.mocked(evalApi.crearEvaluacion).mockResolvedValue({ ok: true, datos: { evaluacion: { id: "e2" } } } as never)
    const datos: DatosEvaluacion = {
      titulo: "Parcial 1 (sustituta)",
      instrucciones: null,
      fechaPublicacion: "2026-12-10T08:00",
      fechaApertura: "2026-12-11T08:00",
      fechaCierre: "2026-12-11T20:00",
      duracionMinutos: 60,
      intentosMaximos: 1,
      navegacion: "libre",
      ordenAleatorioPreguntas: false,
      ordenAleatorioOpciones: false,
      verRespuestas: "al_publicar",
      verAciertos: "al_publicar",
      verCorrectas: "al_publicar",
    }
    expect(await crearEvaluacionAction("as1", { ...datos, sustituyeAId: "e1" })).toEqual({ ok: true, evaluacionId: "e2" })
    expect(vi.mocked(evalApi.crearEvaluacion).mock.calls[0]?.[1]).toMatchObject({ sustituyeAId: "e1", titulo: "Parcial 1 (sustituta)" })
    await crearEvaluacionAction("as1", datos)
    expect(vi.mocked(evalApi.crearEvaluacion).mock.calls[1]?.[1]).not.toHaveProperty("sustituyeAId")
    expect(await crearEvaluacionAction("as1", { ...datos, sustituyeAId: "../x" })).toMatchObject({ ok: false })
    expect(evalApi.crearEvaluacion).toHaveBeenCalledTimes(2)
  })

  it("la evaluación del tutor llega con invalidada y enlaces nulos por defecto", () => {
    const e = aEvaluacionTutor(como<EvaluacionTutorApi>({ permisos: {} }))
    expect(e).toMatchObject({ invalidada: null, sustituyeA: null, sustituidaPor: null, permisos: { invalidar: false } })
    expect(etiquetaOrigenFin.invalidacion).toBeTruthy()
  })
})

describe("calificaciones y estudiante", () => {
  it("el estudiante con plazo abierto no admite «No rendida» y no cuenta en «los que faltan»", () => {
    const permisos = { registrarNoRendida: true }
    expect(puedeRegistrarNoRendida({ estado: "sin_rendir" }, permisos)).toBe(true)
    expect(puedeRegistrarNoRendida({ estado: "sin_rendir", plazoAbierto: true }, permisos)).toBe(false)
    expect(contarSinRendir([{ estado: "sin_rendir" }, { estado: "sin_rendir", plazoAbierto: true }, { estado: "calificada" }])).toBe(1)
  })

  it("los bloqueos de publicación nuevos tienen texto", () => {
    expect(textoBloqueoPublicacion("solicitudes-plazo-pendientes")).toMatch(/solicitudes de plazo pendientes/)
    expect(textoBloqueoPublicacion("plazos-individuales-abiertos")).toMatch(/plazo abierto/)
  })

  it("los adaptadores toleran los campos nuevos ausentes", () => {
    const c = aCalificacionesDeEvaluacion(como<CalificacionesDeEvaluacionApi>({ evaluacion: { id: "e1" }, estudiantes: [{ matriculaId: "m1" }, { matriculaId: "m2", plazoAbierto: true, cierreEfectivo: { texto: "12/12/2026 23:59" } }] }))
    expect(c.evaluacion.invalidada).toBeNull()
    expect(c.estudiantes[0]).toMatchObject({ plazoAbierto: false, cierreEfectivo: null })
    expect(c.estudiantes[1]).toMatchObject({ plazoAbierto: true })
  })

  it("el estudiante ve plazo extendido, cierre original, tiempo adicional e invalidada solo si el backend los envía", () => {
    const lista = aMisEvaluaciones(como<MisEvaluacionesApi>({ cursos: [{ evaluaciones: [{ id: "e1" }, { id: "e2", plazoExtendido: true, cierreOriginal: { texto: "05/12/2026 23:59" }, tiempoAdicional: 30, invalidada: { en: { texto: "06/12/2026 10:00" }, motivo: "Error" } }] }] }))
    expect(lista.cursos[0]?.evaluaciones[0]).toMatchObject({ plazoExtendido: false, cierreOriginal: null, tiempoAdicional: 0, invalidada: null })
    expect(lista.cursos[0]?.evaluaciones[1]).toMatchObject({ plazoExtendido: true, tiempoAdicional: 30, cierreOriginal: { texto: "05/12/2026 23:59" }, invalidada: { motivo: "Error" } })
    expect(aEvaluacionEstudiante(como<EvaluacionEstudianteApi>({ id: "e1" }))).toMatchObject({ plazoExtendido: false, tiempoAdicional: 0, invalidada: null })
    expect(textoMotivoSinInicio("invalidada")).toMatch(/invalidada/)
  })
})
