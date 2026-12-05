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
}))

import { puedeAcceder } from "@/lib/access"
import * as api from "@/lib/actividades/plazos-api"
import { aprobarSolicitudPlazoAction, cancelarSolicitudPlazoAction, concederPlazoAction, rechazarSolicitudPlazoAction, solicitarPlazoAction } from "@/lib/actividades/plazos-actions"
import {
  CODIGOS_PLAZO,
  aPlazosDeActividad,
  aSolicitudPlazo,
  mensajeErrorPlazo,
  resumenDestinatarios,
  textoResolucion,
  validarSolicitudPlazo,
  type DatosSolicitudPlazo,
  type PlazosDeActividadApi,
  type SolicitudPlazoApi,
} from "@/lib/actividades/plazos"
import { aActividadEstudiante, aEntregasDeActividad, aMisActividades, fechaLocalLegible, type ActividadEstudianteApi, type EntregasDeActividadApi, type MisActividadesApi } from "@/lib/actividades/tipos"
import { construirNavegacion } from "@/lib/navigation"
import { RUTAS, buscarRuta } from "@/lib/modules"
import { usuarios } from "@/lib/mock-data"

const como = <T>(x: unknown) => x as T
const fecha = (local: string, texto: string) => ({ iso: `${local}:00.000Z`, texto, local })
const AHORA = new Date("2026-12-03T15:00:00.000Z") // 10:00 en Ecuador
const estudiante = { situacion: { tienePostulaciones: true, tieneMatricula: true } }

const solicitud: SolicitudPlazoApi = {
  id: "s1",
  actividad: { id: "a1", titulo: "Ensayo", asignaturaId: "as1", modalidad: "individual" },
  evaluacion: null,
  minutosAdicionales: null,
  asignatura: { id: "as1", nombre: "Redacción" },
  curso: { id: "c1", nombre: "Curso 2026-II", estado: "en_curso", estadoEtiqueta: "En curso" },
  tipo: "extension",
  alcance: "seleccionados",
  nuevaFecha: fecha("2026-12-12T23:59", "12/12/2026 23:59"),
  motivo: "Problemas de conexión",
  directa: false,
  estado: "pendiente",
  solicitadoPor: { nombres: "Luis", apellidos: "Mora", correo: "luis.mora@tutor.example" },
  solicitadoEn: fecha("2026-12-03T09:00", "03/12/2026 09:00"),
  resueltoPor: null,
  resueltoEn: null,
  motivoResolucion: null,
  vencimientoAnterior: null,
  canceladaEn: null,
  origenCancelacion: null,
  destinatarios: [
    { tipo: "estudiante", matriculaId: "m1", grupoId: null, nombre: "Pérez Ana" },
    { tipo: "estudiante", matriculaId: "m2", grupoId: null, nombre: "Ruiz Eva" },
  ],
  propia: true,
  puedeCancelar: true,
  puedeAprobar: false,
  puedeRechazar: false,
}

const datos: DatosSolicitudPlazo = { tipo: "extension", alcance: "seleccionados", matriculaIds: ["m1"], nuevaFecha: "2026-12-12T23:59", motivo: "  Problemas de conexión  " }
const exito = { ok: true as const, datos: { solicitud, avisos: ["Ana Pérez ya tiene «Sin entrega» sin publicar."] } }

beforeEach(() => {
  estado.rol = "tutor"
  vi.clearAllMocks()
})

describe("ruta /solicitudes-plazo", () => {
  it("está registrada, implementada y es de la gestión (D-168)", () => {
    const r = RUTAS.find((x) => x.ruta === "/solicitudes-plazo")
    expect(r).toMatchObject({ id: "solicitudes-plazo", titulo: "Extensiones y reaperturas", estado: "implementada", roles: ["admin", "coordinador"] })
    expect(buscarRuta("/solicitudes-plazo/")?.id).toBe("solicitudes-plazo")
  })

  it("entran el administrador y el coordinador; el tutor, el estudiante y el postulante, no", () => {
    expect(puedeAcceder("/solicitudes-plazo", "admin")).toBe(true)
    expect(puedeAcceder("/solicitudes-plazo", "coordinador")).toBe(true)
    expect(puedeAcceder("/solicitudes-plazo", "tutor")).toBe(false)
    expect(puedeAcceder("/solicitudes-plazo", "postulante", estudiante)).toBe(false)
    expect(puedeAcceder("/solicitudes-plazo", "postulante", { situacion: { tienePostulaciones: true, tieneMatricula: false } })).toBe(false)
  })

  it("está en el menú de la gestión y no en el del tutor ni el del estudiante; ya no figura como pendiente de la fase C", () => {
    for (const cuenta of usuarios) {
      for (const rol of cuenta.roles) {
        const hrefs = construirNavegacion(rol, cuenta).flatMap((s) => s.items.map((i) => i.href))
        expect(hrefs.includes("/solicitudes-plazo"), `${cuenta.nombre} (${rol})`).toBe(rol === "admin" || rol === "coordinador")
      }
    }
    const pendientes = RUTAS.flatMap((r) => r.pendientes ?? [])
    expect(pendientes.some((p) => /Extensiones y reaperturas/.test(p))).toBe(false)
  })
})

describe("formato de fecha del plazo", () => {
  it("las fechas llegan como DD/MM/AAAA HH:mm de Ecuador y se conservan en las vistas", () => {
    const s = aSolicitudPlazo(como<SolicitudPlazoApi>({ ...solicitud, destinatarios: null, puedeCancelar: undefined }))
    expect(s.nuevaFecha?.texto).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/)
    expect(s.destinatarios).toEqual([])
    expect(s.puedeCancelar).toBe(false)
    expect(fechaLocalLegible("2026-12-12T23:59")).toBe("12/12/2026 23:59")
    expect(textoResolucion({ ...solicitud, estado: "aprobada", resueltoPor: { nombres: "Carla", apellidos: "Vera", correo: "c@x.example" }, resueltoEn: fecha("2026-12-04T08:00", "04/12/2026 08:00") })).toBe("Aprobada por Carla Vera el 04/12/2026 08:00")
    expect(textoResolucion({ ...solicitud, estado: "cancelada", origenCancelacion: "sistema", canceladaEn: fecha("2026-12-05T08:00", "05/12/2026 08:00") })).toBe("Cancelada por el sistema el 05/12/2026 08:00")
    expect(resumenDestinatarios(solicitud)).toBe("Pérez Ana y 1 más")
    expect(resumenDestinatarios({ ...solicitud, alcance: "todos", destinatarios: [] })).toBe("Todos los estudiantes")
  })

  it("el plazo vigente y las marcas de extensión llegan con valores por defecto si faltan", () => {
    const p = aPlazosDeActividad(como<PlazosDeActividadApi>({ actividad: {}, curso: {}, permisos: undefined, solicitudes: null, sujetos: null }))
    expect(p).toMatchObject({ permisos: { solicitar: false, resolver: false, conceder: false }, solicitudes: [], sujetos: [], aviso: null })
    const e = aEntregasDeActividad(como<EntregasDeActividadApi>({ totales: {}, sujetos: [{ tipo: "estudiante", plazo: fecha("2026-12-12T23:59", "12/12/2026 23:59"), plazoExtendido: true }, { tipo: "estudiante" }] }))
    expect(e.sujetos[0]).toMatchObject({ plazoExtendido: true, plazo: { texto: "12/12/2026 23:59" } })
    expect(e.sujetos[1]).toMatchObject({ plazoExtendido: false, plazo: null })
  })

  it("el estudiante ve el plazo efectivo, la marca y el vencimiento original", () => {
    const a = aActividadEstudiante(como<ActividadEstudianteApi>({ id: "a1", fechaVencimiento: fecha("2026-12-12T23:59", "12/12/2026 23:59"), vencimientoOriginal: fecha("2026-12-05T23:59", "05/12/2026 23:59"), plazoExtendido: true }))
    expect(a).toMatchObject({ plazoExtendido: true, vencimientoOriginal: { texto: "05/12/2026 23:59" }, fechaVencimiento: { texto: "12/12/2026 23:59" } })
    // D-178: que el estudiante no vea el motivo lo garantiza el backend (prueba de integración de plazos); aquí no hay campo que lo muestre.
    const sinFase = aActividadEstudiante(como<ActividadEstudianteApi>({ id: "a2", fechaVencimiento: fecha("2026-12-05T23:59", "05/12/2026 23:59") }))
    expect(sinFase).toMatchObject({ plazoExtendido: false, vencimientoOriginal: { texto: "05/12/2026 23:59" } })
    const lista = aMisActividades(como<MisActividadesApi>({ cursos: [{ asignaturas: [{ actividades: [{ id: "a1", fechaVencimiento: fecha("2026-12-12T23:59", "12/12/2026 23:59"), plazoExtendido: true }] }] }] }))
    expect(lista.cursos[0].asignaturas[0].actividades[0]).toMatchObject({ plazoExtendido: true, vencimientoOriginal: { texto: "12/12/2026 23:59" } })
  })
})

describe("validación del diálogo de plazos", () => {
  const ok = { ...datos, motivo: "Problemas de conexión" }
  const valida = (d: unknown, vigente: string | null = "2026-12-05T23:59") => validarSolicitudPlazo(d, "individual", vigente, AHORA)

  it("acepta una extensión para seleccionados con fecha futura y posterior al plazo vigente", () => {
    expect(valida(ok)).toBeNull()
  })

  it("D-172: una extensión no es para todos; una reapertura sí", () => {
    expect(valida({ ...ok, alcance: "todos", matriculaIds: undefined })).toMatch(/solo para estudiantes o grupos seleccionados/)
    expect(valida({ ...ok, tipo: "reapertura", alcance: "todos", matriculaIds: undefined })).toBeNull()
    expect(valida({ ...ok, tipo: "reapertura", alcance: "todos" })).toMatch(/Con «todos»/)
  })

  it("exige destinatarios de la modalidad de la actividad", () => {
    expect(valida({ ...ok, matriculaIds: [] })).toBe("Elige al menos un estudiante.")
    expect(validarSolicitudPlazo({ ...ok, matriculaIds: undefined, grupoIds: [] }, "grupal", null, AHORA)).toBe("Elige al menos un grupo.")
    expect(validarSolicitudPlazo({ ...ok, matriculaIds: undefined, grupoIds: ["g1"] }, "grupal", null, AHORA)).toBeNull()
    expect(valida({ ...ok, grupoIds: ["g1"] })).toMatch(/no es válida/)
    expect(valida({ ...ok, matriculaIds: ["../x"] })).toMatch(/no es válida/)
  })

  it("la nueva fecha es válida, futura y posterior al plazo vigente", () => {
    expect(valida({ ...ok, nuevaFecha: "" })).toMatch(/Elige la nueva fecha/)
    expect(valida({ ...ok, nuevaFecha: "2026-02-30T10:00" })).toMatch(/Elige la nueva fecha/)
    expect(valida({ ...ok, nuevaFecha: "2026-12-03T09:00" })).toBe("La nueva fecha debe ser posterior a este momento.")
    expect(valida({ ...ok, nuevaFecha: "2026-12-05T23:59" })).toBe("La nueva fecha debe ser posterior al plazo vigente.")
    expect(valida({ ...ok, nuevaFecha: "2026-12-04T23:59" }, null)).toBeNull()
  })

  it("el motivo lleva de 3 a 2000 caracteres", () => {
    expect(valida({ ...ok, motivo: "  ab " })).toMatch(/Escribe el motivo/)
    expect(valida({ ...ok, motivo: "x".repeat(2001) })).toMatch(/Escribe el motivo/)
    expect(valida({ ...ok, motivo: "x".repeat(2000) })).toBeNull()
    expect(valida(null)).toMatch(/no son válidos/)
  })
})

describe("acciones de plazos", () => {
  it("el tutor solicita: normaliza, llama al backend y devuelve los avisos (D-177)", async () => {
    vi.mocked(api.solicitarPlazo).mockResolvedValue(exito as never)
    const r = await solicitarPlazoAction("a1", { ...datos, nuevaFecha: "2099-12-12T23:59" })
    expect(r).toEqual({ ok: true, avisos: exito.datos.avisos })
    expect(vi.mocked(api.solicitarPlazo).mock.calls[0]).toEqual(["a1", { tipo: "extension", alcance: "seleccionados", matriculaIds: ["m1"], nuevaFecha: "2099-12-12T23:59", motivo: "Problemas de conexión" }])
  })

  it("solo el tutor solicita y cancela; solo la gestión aprueba, rechaza y concede; sin sesión nadie", async () => {
    const futuro = { ...datos, nuevaFecha: "2099-12-12T23:59" }
    for (const rol of ["admin", "coordinador", "postulante", null]) {
      estado.rol = rol
      expect(await solicitarPlazoAction("a1", futuro), String(rol)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/permiso/) })
      expect(await cancelarSolicitudPlazoAction("s1")).toMatchObject({ ok: false })
    }
    for (const rol of ["tutor", "postulante", null]) {
      estado.rol = rol
      expect(await concederPlazoAction("a1", futuro), String(rol)).toMatchObject({ ok: false })
      expect(await aprobarSolicitudPlazoAction("s1", null)).toMatchObject({ ok: false })
      expect(await rechazarSolicitudPlazoAction("s1", "No procede")).toMatchObject({ ok: false })
    }
    for (const f of [api.solicitarPlazo, api.cancelarSolicitudPlazo, api.concederPlazo, api.aprobarSolicitudPlazo, api.rechazarSolicitudPlazo]) expect(f).not.toHaveBeenCalled()
  })

  it("la gestión concede, aprueba y rechaza; rechazar exige motivo; aprobar admite motivo opcional", async () => {
    estado.rol = "coordinador"
    vi.mocked(api.concederPlazo).mockResolvedValue({ ok: true, datos: { solicitud, avisos: [] } } as never)
    vi.mocked(api.aprobarSolicitudPlazo).mockResolvedValue({ ok: true, datos: { solicitud, avisos: [] } } as never)
    vi.mocked(api.rechazarSolicitudPlazo).mockResolvedValue({ ok: true, datos: { solicitud, avisos: [] } } as never)
    expect(await concederPlazoAction("a1", { ...datos, nuevaFecha: "2099-12-12T23:59" })).toEqual({ ok: true, avisos: [] })
    expect(await aprobarSolicitudPlazoAction("s1", "  ")).toEqual({ ok: true, avisos: [] })
    expect(vi.mocked(api.aprobarSolicitudPlazo).mock.calls[0]).toEqual(["s1", undefined])
    expect(await rechazarSolicitudPlazoAction("s1", "  no ")).toMatchObject({ ok: false, mensaje: expect.stringMatching(/motivo/) })
    expect(api.rechazarSolicitudPlazo).not.toHaveBeenCalled()
    expect(await rechazarSolicitudPlazoAction("s1", " No procede ")).toEqual({ ok: true, avisos: [] })
    expect(vi.mocked(api.rechazarSolicitudPlazo).mock.calls[0]).toEqual(["s1", "No procede"])
  })

  it("no envía al backend una solicitud inválida ni ids de formato incorrecto", async () => {
    expect(await solicitarPlazoAction("a1", { ...datos, tipo: "extension", alcance: "todos", matriculaIds: undefined, nuevaFecha: "2099-12-12T23:59" })).toMatchObject({ ok: false, mensaje: expect.stringMatching(/seleccionados/) })
    expect(await solicitarPlazoAction("../x", datos)).toMatchObject({ ok: false })
    expect(await cancelarSolicitudPlazoAction("a/b")).toMatchObject({ ok: false })
    expect(api.solicitarPlazo).not.toHaveBeenCalled()
    expect(api.cancelarSolicitudPlazo).not.toHaveBeenCalled()
  })

  it("traduce el error del backend por su código", async () => {
    vi.mocked(api.solicitarPlazo).mockResolvedValue({ ok: false, estado: 409, error: "calificaciones-publicadas", mensaje: "x" } as never)
    expect(await solicitarPlazoAction("a1", { ...datos, nuevaFecha: "2099-12-12T23:59" })).toEqual({ ok: false, mensaje: mensajeErrorPlazo("calificaciones-publicadas", "x") })
    for (const codigo of ["calificaciones-publicadas", "plazos-solo-lectura", "solicitud-resuelta", "autoaprobacion", "fecha-pasada", "fecha-no-posterior", "destinatarios-invalidos", "motivo-obligatorio"]) {
      expect(CODIGOS_PLAZO).toContain(codigo)
      expect(mensajeErrorPlazo(codigo, "x")).not.toBe("x")
    }
    expect(mensajeErrorPlazo("desconocido", "texto del backend")).toBe("texto del backend")
  })
})
