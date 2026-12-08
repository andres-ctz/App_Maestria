import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ rol: "tutor" as string | null }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.rol ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/seguimiento/api", async (original) => ({
  ...(await original<typeof import("@/lib/seguimiento/api")>()),
  crearRegistro: vi.fn(),
  crearCompromiso: vi.fn(),
  cambiarEstadoCompromiso: vi.fn(),
  anularRegistro: vi.fn(),
  verSeguimientoGestion: vi.fn(),
}))

import { puedeAcceder } from "@/lib/access"
import { buscarRuta } from "@/lib/modules"
import * as api from "@/lib/seguimiento/api"
import { anularRegistroAction, cambiarEstadoCompromisoAction, cargarDetalleGestionAction, crearCompromisoAction, crearRegistroAction } from "@/lib/seguimiento/actions"
import {
  aDetalleSeguimiento,
  aListaSeguimiento,
  aMiSeguimiento,
  consultaFiltros,
  cuerpoAnulacion,
  cuerpoCompromiso,
  cuerpoEstado,
  cuerpoRegistro,
  mensajeErrorSeguimiento,
  puedeAnularRegistro,
  puedeCambiarEstado,
  validarAnulacion,
  validarCompromiso,
  validarEstado,
  validarRegistro,
  type CompromisoApi,
  type FormularioRegistro,
  type RegistroApi,
} from "@/lib/seguimiento/tipos"

const AHORA = "2026-12-05T10:00"
const contacto: FormularioRegistro = { tipo: "contacto_tutoria", medio: "llamada", resultado: "contactado", fechaContacto: "2026-12-04T09:30", descripcion: "  Se habló del avance.  ", asignaturaId: "" }
const observacion: FormularioRegistro = { tipo: "observacion", medio: "", resultado: "", fechaContacto: "2026-12-04T09:30", descripcion: "Nota interna", asignaturaId: "as1" }
const fecha = { iso: "2026-12-04T14:30:00.000Z", texto: "04/12/2026 09:30", local: "2026-12-04T09:30" }

beforeEach(() => {
  estado.rol = "tutor"
  vi.clearAllMocks()
})

describe("adaptadores defensivos", () => {
  it("la lista tolera nulos, tipos incorrectos y filas sin id", () => {
    expect(aListaSeguimiento(null)).toEqual([])
    expect(aListaSeguimiento({ estudiantes: null })).toEqual([])
    const filas = aListaSeguimiento({ estudiantes: [null, { matriculaId: 5 }, { matriculaId: "m1", estudiante: null, curso: null, conteos: { registros: "x", compromisosVencidos: 2 } }] })
    expect(filas).toHaveLength(1)
    expect(filas[0]).toMatchObject({ matriculaId: "m1", programa: null, conteos: { registros: 0, compromisosPendientes: 0, compromisosVencidos: 2 } })
  })

  it("el detalle devuelve null sin matrícula y no escribe si puedeEscribir no es true", () => {
    expect(aDetalleSeguimiento(null)).toBeNull()
    expect(aDetalleSeguimiento({ matricula: {} })).toBeNull()
    const d = aDetalleSeguimiento({ matricula: { id: "m1", puedeEscribir: "si" }, registros: [{ id: "r1", tipo: "raro" }, { id: "r2", tipo: "observacion", fechaContacto: null, autor: null, anulacion: null }], compromisos: [{ id: "c1", fechaLimite: { fecha: "2026-12-10" }, estado: "inventado", historial: [null, { estadoAnterior: "pendiente", estadoNuevo: "cumplido", creadoEn: fecha }] }] })
    expect(d?.matricula.puedeEscribir).toBe(false)
    expect(d?.registros.map((r) => r.id)).toEqual(["r2"])
    expect(d?.registros[0].fechaContacto.texto).toBe("Sin fecha")
    expect(d?.compromisos[0]).toMatchObject({ estado: "pendiente", vencido: false, fechaLimite: { texto: "10/12/2026" } })
    expect(d?.compromisos[0].historial).toHaveLength(1)
  })

  it("Mi seguimiento sin autoría: nulos y cursos mal formados", () => {
    expect(aMiSeguimiento(undefined)).toEqual([])
    const c = aMiSeguimiento({ cursos: [null, { matriculaId: "m1", curso: { id: "c", nombre: "Curso A" }, registros: [{ id: "r1", tipo: "seguimiento", fechaContacto: fecha, descripcion: "Hola", asignatura: null }], compromisos: null }] })
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ soloLectura: true, compromisos: [] })
    expect(c[0].registros[0]).toMatchObject({ autor: null, anulacion: null })
  })
})

describe("validación del registro", () => {
  it("el contacto de tutoría exige medio y resultado; los demás tipos no", () => {
    expect(validarRegistro(contacto, AHORA)).toBeNull()
    expect(validarRegistro({ ...contacto, medio: "" }, AHORA)).toMatchObject({ campo: "medio" })
    expect(validarRegistro({ ...contacto, resultado: "" }, AHORA)).toMatchObject({ campo: "resultado" })
    expect(validarRegistro(observacion, AHORA)).toBeNull()
    expect(validarRegistro({ ...observacion, tipo: "seguimiento" }, AHORA)).toBeNull()
  })

  it("rechaza fecha futura, fecha mal formada y descripción vacía o larga", () => {
    expect(validarRegistro({ ...contacto, fechaContacto: "2026-12-05T10:01" }, AHORA)).toMatchObject({ campo: "fechaContacto", mensaje: expect.stringMatching(/futura/) })
    expect(validarRegistro({ ...contacto, fechaContacto: AHORA }, AHORA)).toBeNull()
    expect(validarRegistro({ ...contacto, fechaContacto: "05/12/2026" }, AHORA)).toMatchObject({ campo: "fechaContacto" })
    expect(validarRegistro({ ...contacto, fechaContacto: "2026-02-31T10:00" }, AHORA)).toMatchObject({ campo: "fechaContacto" })
    expect(validarRegistro({ ...contacto, descripcion: "   " }, AHORA)).toMatchObject({ campo: "descripcion" })
    expect(validarRegistro({ ...contacto, descripcion: "x".repeat(2001) }, AHORA)).toMatchObject({ campo: "descripcion" })
    expect(validarRegistro({ ...contacto, tipo: "otro" as never }, AHORA)).toMatchObject({ campo: "tipo" })
    expect(validarRegistro({ ...contacto, asignaturaId: "../x" }, AHORA)).toMatchObject({ campo: "asignaturaId" })
  })

  it("el cuerpo enviado: recorta, y solo el contacto de tutoría lleva medio y resultado", () => {
    expect(cuerpoRegistro(contacto)).toEqual({ tipo: "contacto_tutoria", medio: "llamada", resultado: "contactado", fechaContacto: "2026-12-04T09:30", descripcion: "Se habló del avance." })
    expect(cuerpoRegistro({ ...observacion, medio: "correo", resultado: "contactado" })).toEqual({ tipo: "observacion", fechaContacto: "2026-12-04T09:30", descripcion: "Nota interna", asignaturaId: "as1" })
  })
})

describe("compromisos y estados", () => {
  it("fecha límite: no anterior a hoy y real", () => {
    const f = { descripcion: " Entregar el ensayo ", fechaLimite: "2026-12-05", registroId: "" }
    expect(validarCompromiso(f, "2026-12-05")).toBeNull()
    expect(validarCompromiso({ ...f, fechaLimite: "2026-12-04" }, "2026-12-05")).toMatchObject({ campo: "fechaLimite" })
    expect(validarCompromiso({ ...f, fechaLimite: "2026-13-01" }, "2026-12-05")).toMatchObject({ campo: "fechaLimite" })
    expect(validarCompromiso({ ...f, descripcion: "" }, "2026-12-05")).toMatchObject({ campo: "descripcion" })
    expect(cuerpoCompromiso({ ...f, registroId: "r1" })).toEqual({ descripcion: "Entregar el ensayo", fechaLimite: "2026-12-05", registroId: "r1" })
    expect(cuerpoCompromiso(f)).toEqual({ descripcion: "Entregar el ensayo", fechaLimite: "2026-12-05" })
  })

  it("el motivo es obligatorio para No cumplido y Cancelado, no para Cumplido", () => {
    expect(validarEstado("cumplido", "")).toBeNull()
    expect(validarEstado("no_cumplido", "")).toMatchObject({ campo: "motivo" })
    expect(validarEstado("cancelado", "  ab ")).toMatchObject({ campo: "motivo" })
    expect(validarEstado("cancelado", "Ya no aplica")).toBeNull()
    expect(validarEstado("pendiente", "x")).toMatchObject({ campo: "estado" })
    expect(cuerpoEstado("cumplido", "  ")).toEqual({ estado: "cumplido" })
    expect(cuerpoEstado("no_cumplido", " No asistió ")).toEqual({ estado: "no_cumplido", motivo: "No asistió" })
  })

  it("anular exige motivo y valida el reemplazo si lo hay", () => {
    expect(validarAnulacion("", null, AHORA)).toMatchObject({ campo: "motivo" })
    expect(validarAnulacion("Error de fecha", null, AHORA)).toBeNull()
    expect(validarAnulacion("Error de fecha", { ...contacto, medio: "" }, AHORA)).toMatchObject({ campo: "medio" })
    expect(cuerpoAnulacion(" Error ", null)).toEqual({ motivo: "Error" })
    expect(cuerpoAnulacion("Error de fecha", contacto)).toEqual({ motivo: "Error de fecha", reemplazo: cuerpoRegistro(contacto) })
  })

  it("solo el autor anula, solo con escritura y solo registros vigentes; solo lo pendiente cambia de estado", () => {
    const r = { id: "r1", autor: { id: "u1", nombres: "A", apellidos: "B" }, anulacion: null } as unknown as RegistroApi
    expect(puedeAnularRegistro(r, "u1", true)).toBe(true)
    expect(puedeAnularRegistro(r, "u2", true)).toBe(false)
    expect(puedeAnularRegistro(r, null, true)).toBe(false)
    expect(puedeAnularRegistro(r, "u1", false)).toBe(false)
    expect(puedeAnularRegistro({ ...r, anulacion: { anuladoPor: null, anuladoEn: null, motivo: "x" } }, "u1", true)).toBe(false)
    expect(puedeCambiarEstado({ estado: "pendiente" } as CompromisoApi, true)).toBe(true)
    expect(puedeCambiarEstado({ estado: "cumplido" } as CompromisoApi, true)).toBe(false)
    expect(puedeCambiarEstado({ estado: "pendiente" } as CompromisoApi, false)).toBe(false)
  })

  it("los códigos del backend se traducen y lo desconocido conserva el mensaje del backend", () => {
    for (const c of ["datos-invalidos", "fecha-futura", "fecha-invalida", "descripcion-obligatoria", "descripcion-larga", "fecha-pasada", "registro-anulado", "motivo-obligatorio", "transicion-invalida", "solo-el-autor", "ya-anulado", "seguimiento-solo-lectura"]) {
      expect(mensajeErrorSeguimiento(c, "x"), c).not.toBe("x")
    }
    expect(mensajeErrorSeguimiento("raro", "Mensaje del servidor")).toBe("Mensaje del servidor")
  })
})

describe("filtros de consulta", () => {
  it("solo viajan ids válidos y la bandera de retiradas", () => {
    expect(consultaFiltros({})).toBe("")
    expect(consultaFiltros({ cursoId: "c1", asignaturaId: "../x", incluirRetiradas: true })).toBe("?cursoId=c1&incluirRetiradas=true")
    expect(consultaFiltros({ programaId: "p1", incluirRetiradas: false })).toBe("?programaId=p1")
  })
})

describe("acciones por rol", () => {
  const ok = { ok: true as const, datos: {} }

  it("el tutor escribe y el cuerpo enviado es el normalizado", async () => {
    vi.mocked(api.crearRegistro).mockResolvedValue(ok)
    // La fecha del contacto se valida contra «ahora»: se usa un instante pasado.
    expect(await crearRegistroAction("m1", contacto)).toEqual({ ok: true })
    expect(vi.mocked(api.crearRegistro).mock.calls[0]).toEqual(["m1", cuerpoRegistro(contacto)])
    vi.mocked(api.cambiarEstadoCompromiso).mockResolvedValue(ok)
    expect(await cambiarEstadoCompromisoAction("m1", "c1", "no_cumplido", " No vino ")).toEqual({ ok: true })
    expect(vi.mocked(api.cambiarEstadoCompromiso).mock.calls[0]).toEqual(["c1", { estado: "no_cumplido", motivo: "No vino" }])
    vi.mocked(api.anularRegistro).mockResolvedValue(ok)
    expect(await anularRegistroAction("m1", "r1", "Error", null)).toEqual({ ok: true })
    expect(vi.mocked(api.anularRegistro).mock.calls[0]).toEqual(["r1", { motivo: "Error" }])
  })

  it("administrador, coordinador, estudiante y sin sesión no escriben ni llaman al backend", async () => {
    for (const rol of ["admin", "coordinador", "postulante", null]) {
      estado.rol = rol
      expect(await crearRegistroAction("m1", contacto), String(rol)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/permiso/) })
      expect(await crearCompromisoAction("m1", { descripcion: "x", fechaLimite: "2999-01-01", registroId: "" })).toMatchObject({ ok: false })
      expect(await cambiarEstadoCompromisoAction("m1", "c1", "cumplido", "")).toMatchObject({ ok: false })
      expect(await anularRegistroAction("m1", "r1", "Error")).toMatchObject({ ok: false })
    }
    expect(api.crearRegistro).not.toHaveBeenCalled()
    expect(api.crearCompromiso).not.toHaveBeenCalled()
    expect(api.cambiarEstadoCompromiso).not.toHaveBeenCalled()
    expect(api.anularRegistro).not.toHaveBeenCalled()
  })

  it("ids inválidos, datos mal formados y motivo ausente no se envían", async () => {
    for (const id of ["../x", "", "a/b", undefined, 5]) {
      expect(await crearRegistroAction(id as never, contacto)).toMatchObject({ ok: false })
      expect(await cambiarEstadoCompromisoAction("m1", id as never, "cumplido", "")).toMatchObject({ ok: false })
      expect(await anularRegistroAction("m1", id as never, "Error")).toMatchObject({ ok: false })
    }
    expect(await crearRegistroAction("m1", null as never)).toMatchObject({ ok: false })
    expect(await crearRegistroAction("m1", { ...contacto, fechaContacto: "2999-01-01T00:00" })).toMatchObject({ ok: false, mensaje: expect.stringMatching(/futura/) })
    expect(await cambiarEstadoCompromisoAction("m1", "c1", "cancelado", "")).toMatchObject({ ok: false, mensaje: expect.stringMatching(/motivo/) })
    expect(await anularRegistroAction("m1", "r1", "")).toMatchObject({ ok: false })
    expect(api.crearRegistro).not.toHaveBeenCalled()
    expect(api.cambiarEstadoCompromiso).not.toHaveBeenCalled()
    expect(api.anularRegistro).not.toHaveBeenCalled()
  })

  it("el error del backend se traduce por su código", async () => {
    vi.mocked(api.anularRegistro).mockResolvedValue({ ok: false, estado: 409, error: "solo-el-autor", mensaje: "x" })
    expect(await anularRegistroAction("m1", "r1", "Error")).toEqual({ ok: false, mensaje: mensajeErrorSeguimiento("solo-el-autor", "x") })
  })

  it("la ficha de gestión es solo para administrador y coordinador", async () => {
    vi.mocked(api.verSeguimientoGestion).mockResolvedValue({ ok: true, datos: { matricula: {} } as never })
    for (const rol of ["tutor", "postulante", null]) {
      estado.rol = rol
      expect(await cargarDetalleGestionAction("m1"), String(rol)).toMatchObject({ ok: false })
    }
    expect(api.verSeguimientoGestion).not.toHaveBeenCalled()
    for (const rol of ["admin", "coordinador"]) {
      estado.rol = rol
      expect(await cargarDetalleGestionAction("m1"), rol).toMatchObject({ ok: true })
    }
    expect(await cargarDetalleGestionAction("../x")).toMatchObject({ ok: false })
  })
})

describe("ruta del detalle y acceso", () => {
  it("/tutor/estudiantes/<id> está registrada y es solo del tutor", () => {
    expect(buscarRuta("/tutor/estudiantes/m1")?.roles).toEqual(["tutor"])
    expect(buscarRuta("/tutor/estudiantes/a/b")).toBeUndefined()
    expect(buscarRuta("/tutor/estudiantes/../x")).toBeUndefined()
    expect(puedeAcceder("/tutor/estudiantes/m1", "tutor")).toBe(true)
    for (const rol of ["admin", "coordinador", "postulante"] as const) expect(puedeAcceder("/tutor/estudiantes/m1", rol, { situacion: { tienePostulaciones: true, tieneMatricula: true } })).toBe(false)
  })

  it("/estudiantes (gestión) sigue sin acceso del tutor y del estudiante", () => {
    expect(puedeAcceder("/estudiantes", "admin")).toBe(true)
    expect(puedeAcceder("/estudiantes", "coordinador")).toBe(true)
    expect(puedeAcceder("/estudiantes", "tutor")).toBe(false)
  })
})

describe("riesgo real y sin datos de ejemplo", () => {
  const leer = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8")
  it("las pantallas de gestión muestran el nivel con textoRiesgo y no quedan textos «pendiente» del riesgo", () => {
    for (const f of ["components/estudiantes/estudiantes-table.tsx", "components/estudiantes/estudiante-sheet.tsx", "components/seguimiento/riesgo.tsx", "app/(app)/dashboard/page.tsx", "lib/seguimiento/tipos.ts"]) {
      const c = leer(f)
      expect(c, f).not.toMatch(/TEXTO_RIESGO_PENDIENTE|Pendiente de definición institucional|no se calcula todavía|pendiente-definicion-institucional/)
      expect(c, f).not.toMatch(/mock-data|RiskBadge|motivosRiesgo|MessageSquarePlus|ContactForm/)
    }
    expect(leer("components/estudiantes/estudiantes-table.tsx")).toContain("NivelRiesgo")
    expect(leer("components/seguimiento/riesgo.tsx")).toContain("textoRiesgo")
  })
  it("/estudiante ya no usa entregas, actividades ni tutor de ejemplo", () => {
    expect(leer("app/(app)/estudiante/page.tsx")).not.toMatch(/actividadesEstudiante|getTutor|\bentregas\b.*mock-data/)
  })
})
