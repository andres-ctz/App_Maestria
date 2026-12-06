import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"

const estado = vi.hoisted(() => ({ rol: "tutor" as string | null }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ leerSesion: async () => (estado.rol ? { rolActivo: estado.rol } : null) }))
vi.mock("@/lib/api/servidor", () => ({ llamarApi: vi.fn(), enviarApi: vi.fn() }))

import { llamarApi, enviarApi } from "@/lib/api/servidor"
import { anularRegistroAction, crearRegistroAction } from "@/lib/seguimiento/actions"
import { idUsuarioBackend } from "@/lib/seguimiento/api"
import { estudianteDeEjemplo, primerNombre } from "@/lib/mi-curso"
import { buscarRuta } from "@/lib/modules"
import {
  aPaginaSeguimiento,
  aResumenGestion,
  asignaturasDelDetalle,
  consultaFiltros,
  destinoDetalle,
  formularioDesdeRegistro,
  hrefPaginaGestion,
  paginaDeConsulta,
  puedeAnularRegistro,
  registrosDeOrigen,
  textoPagina,
  textoRango,
  totalPaginas,
  type DetalleSeguimientoApi,
  type FormularioRegistro,
  type RegistroApi,
} from "@/lib/seguimiento/tipos"

const fecha = { iso: "2026-12-04T14:30:00.000Z", texto: "04/12/2026 09:30", local: "2026-12-04T09:30" }
const registro = (id: string, extra: Partial<RegistroApi> = {}): RegistroApi => ({ id, tipo: "contacto_tutoria", medio: "llamada", resultado: "contactado", fechaContacto: fecha, descripcion: "Se habló del avance.", asignatura: { id: "as1", nombre: "Matemática" }, autor: { id: "u1", nombres: "Ana", apellidos: "Mora" }, creadoEn: fecha, anulacion: null, reemplazaAId: null, reemplazadoPorId: null, ...extra })

beforeEach(() => {
  estado.rol = "tutor"
  vi.clearAllMocks()
})

describe("id de la cuenta en el backend y botón «Anular» (I4)", () => {
  it("con el id de la sesión se anula lo propio; sin id (null) no aparece", async () => {
    vi.mocked(llamarApi).mockResolvedValueOnce({ ok: true, datos: { usuario: { id: "u1" } } })
    const id = await idUsuarioBackend()
    expect(id).toBe("u1")
    expect(llamarApi).toHaveBeenCalledWith("/auth/sesion")
    expect(puedeAnularRegistro(registro("r1"), id, true)).toBe(true)
    expect(puedeAnularRegistro(registro("r2", { autor: { id: "u2", nombres: "", apellidos: "" } }), id, true)).toBe(false)
    expect(puedeAnularRegistro(registro("r3", { anulacion: { anuladoPor: null, anuladoEn: null, motivo: "x" } }), id, true)).toBe(false)
    expect(puedeAnularRegistro(registro("r1"), id, false)).toBe(false)
  })
  it("si la sesión no responde, el id es null y «Anular» no aparece", async () => {
    vi.mocked(llamarApi).mockResolvedValueOnce({ ok: false, estado: 503, error: "no-disponible", mensaje: "x" })
    const id = await idUsuarioBackend()
    expect(id).toBeNull()
    expect(puedeAnularRegistro(registro("r1"), id, true)).toBe(false)
  })
})

describe("acciones: validación antes de llamar al backend", () => {
  const f: FormularioRegistro = { tipo: "contacto_tutoria", medio: "llamada", resultado: "contactado", fechaContacto: "2026-12-04T09:30", descripcion: "x", asignaturaId: "" }
  it("crearRegistroAction rechaza un tipo no válido", async () => {
    const r = await crearRegistroAction("m1", { ...f, tipo: "inventado" as never })
    expect(r).toMatchObject({ ok: false, mensaje: expect.stringMatching(/tipo/i) })
    expect(enviarApi).not.toHaveBeenCalled()
  })
  it("anularRegistroAction rechaza un reemplazo sin tipo", async () => {
    const r = await anularRegistroAction("m1", "r1", "Error de fecha", { ...f, tipo: "" as never })
    expect(r).toMatchObject({ ok: false })
    expect(enviarApi).not.toHaveBeenCalled()
  })
})

describe("formularios del diálogo", () => {
  it("el selector «Registro de origen» excluye los anulados", () => {
    const lista = [registro("r1"), registro("r2", { anulacion: { anuladoPor: null, anuladoEn: null, motivo: "x" } }), registro("r3")]
    expect(registrosDeOrigen(lista).map((r) => r.id)).toEqual(["r1", "r3"])
  })
  it("el contacto corregido parte de los datos del original (M8)", () => {
    expect(formularioDesdeRegistro(registro("r1"))).toEqual({ tipo: "contacto_tutoria", medio: "llamada", resultado: "contactado", fechaContacto: "2026-12-04T09:30", descripcion: "Se habló del avance.", asignaturaId: "as1" })
    const o = formularioDesdeRegistro(registro("r2", { tipo: "observacion", medio: null, resultado: null, asignatura: null, fechaContacto: { ...fecha, local: "" } }))
    expect(o).toMatchObject({ tipo: "observacion", medio: "", resultado: "", asignaturaId: "" })
    expect(o.fechaContacto).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  })
})

describe("detalle del tutor: 404 y asignaturas (I4)", () => {
  it("404 es «no encontrado»; otro error se muestra como error de carga", () => {
    expect(destinoDetalle({ ok: true })).toBe("ok")
    expect(destinoDetalle({ ok: false, estado: 404 })).toBe("no-encontrado")
    for (const estado of [403, 500, 502, 503]) expect(destinoDetalle({ ok: false, estado })).toBe("error")
  })
  it("las asignaturas salen del detalle, sin repetir ni cargar el índice de grupos", () => {
    const a = (id: string) => ({ id, nombre: `Asig ${id}` })
    const d = {
      registros: [registro("r1"), registro("r2", { asignatura: null })],
      notasProvisionales: [{ asignatura: a("as2") }, { asignatura: a("as1") }],
      indicadores: { actividadesVencidas: { items: [{ asignatura: a("as3") }] }, evaluacionesSinRendir: { items: [] }, calificacionesBajoMinimo: { items: [] }, asignaturasNoAprobadas: { items: [{ asignatura: a("as2") }] }, fechasLimitePendientes: { items: [] } },
    } as unknown as DetalleSeguimientoApi
    expect(asignaturasDelDetalle(d).map((x) => x.id).sort()).toEqual(["as1", "as2", "as3"])
    expect(asignaturasDelDetalle({ registros: [], notasProvisionales: null, indicadores: null } as unknown as DetalleSeguimientoApi)).toEqual([])
  })
})

describe("paginación de gestión (D-306)", () => {
  it("la URL lleva pagina y tamano válidos y respeta el máximo de 200", () => {
    expect(consultaFiltros({ cursoId: "c1", pagina: 2 })).toBe("?cursoId=c1&pagina=2")
    expect(consultaFiltros({ pagina: 3, tamano: 500 })).toBe("?pagina=3&tamano=200")
    expect(consultaFiltros({ pagina: 0, tamano: -1 })).toBe("")
    expect(consultaFiltros({ pagina: 1.5 })).toBe("")
  })
  it("los enlaces de página conservan los filtros; la primera página no lleva pagina", () => {
    const filtros = { programaId: "p1", convocatoriaId: "", cursoId: "c1", incluirRetiradas: true }
    expect(hrefPaginaGestion("/estudiantes", filtros, 3)).toBe("/estudiantes?programaId=p1&cursoId=c1&incluirRetiradas=true&pagina=3")
    expect(hrefPaginaGestion("/estudiantes", filtros, 1)).toBe("/estudiantes?programaId=p1&cursoId=c1&incluirRetiradas=true")
    expect(hrefPaginaGestion("/estudiantes", { programaId: "", convocatoriaId: "", cursoId: "", incluirRetiradas: false }, 1)).toBe("/estudiantes")
  })
  it("la página pedida en la URL es un entero positivo; lo demás es la primera", () => {
    expect(paginaDeConsulta("3")).toBe(3)
    for (const v of [undefined, "", "0", "-2", "1.5", "abc", "9999999"]) expect(paginaDeConsulta(v), String(v)).toBe(1)
  })
  it("textos: «Página N de M» y el rango mostrado", () => {
    expect(totalPaginas(230, 50)).toBe(5)
    expect(totalPaginas(0, 50)).toBe(1)
    expect(textoPagina(2, 230, 50)).toBe("Página 2 de 5")
    expect(textoRango(2, 230, 50, 50)).toBe("Estudiantes 51–100 de 230")
    expect(textoRango(5, 230, 50, 30)).toBe("Estudiantes 201–230 de 230")
    expect(textoRango(1, 0, 50, 0)).toBe("Sin estudiantes")
  })
  it("el adaptador lee total, pagina y tamano, y tolera un backend que aún no pagina", () => {
    const fila = (n: number) => ({ matriculaId: `m${n}` })
    const p = aPaginaSeguimiento({ estudiantes: [fila(1), fila(2)], total: 120, pagina: 2, tamano: 2 })
    expect(p).toMatchObject({ total: 120, pagina: 2, tamano: 2 })
    expect(p.filas).toHaveLength(2)
    const sin = aPaginaSeguimiento({ estudiantes: [fila(1), fila(2), fila(3)] })
    expect(sin).toMatchObject({ total: 3, pagina: 1, tamano: 50 })
    expect(textoPagina(sin.pagina, sin.total, sin.tamano)).toBe("Página 1 de 1")
    expect(aPaginaSeguimiento(null)).toMatchObject({ filas: [], total: 0, pagina: 1 })
    expect(aPaginaSeguimiento({ estudiantes: [fila(1)], total: "x" }).total).toBe(1)
  })
})

describe("panel de gestión sin la tarjeta retirada (D-306)", () => {
  const leer = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8")
  it("el resumen ya no trae «bajo el mínimo» y la página no lo muestra", () => {
    expect(aResumenGestion({ matriculasVigentes: 1, estudiantesConCalificacionBajoMinimo: 4 })).not.toHaveProperty("estudiantesConCalificacionBajoMinimo")
    expect(leer("app/(app)/dashboard/page.tsx")).not.toMatch(/BajoMinimo|Con calificación bajo el mínimo/)
  })
  it("el alcance del panel depende del rol", () => {
    const c = leer("app/(app)/dashboard/page.tsx")
    expect(c).toContain("en todos los programas")
    expect(c).toContain("en tus programas")
  })
  it("la descripción de /dashboard habla de conteos reales y de lo pendiente", () => {
    expect(buscarRuta("/dashboard")?.descripcion).toMatch(/Conteos reales.*pendientes de definición institucional/)
  })
})

describe("«Mi curso» con backend no usa datos de ejemplo (I2)", () => {
  it("con el backend, o sin modo disponible, no se consulta mock-data", () => {
    const buscar = vi.fn(() => ({ nombre: "Persona de ejemplo" }) as never)
    expect(estudianteDeEjemplo("backend", "e1", buscar)).toBeNull()
    expect(estudianteDeEjemplo("no-disponible", "e1", buscar)).toBeNull()
    expect(buscar).not.toHaveBeenCalled()
  })
  it("solo en demostración se busca el estudiante de ejemplo", () => {
    const buscar = vi.fn(() => ({ nombre: "Persona de ejemplo" }) as never)
    expect(estudianteDeEjemplo("demo", "e1", buscar)).toMatchObject({ nombre: "Persona de ejemplo" })
    expect(buscar).toHaveBeenCalledWith("e1")
    expect(estudianteDeEjemplo("demo", "x", () => undefined)).toBeNull()
  })
  it("el saludo usa el primer nombre de la sesión", () => {
    expect(primerNombre("  Ana María Mora ")).toBe("Ana")
    expect(primerNombre("")).toBe("estudiante")
  })
  it("el aviso de datos de ejemplo es solo de la demostración", () => {
    const c = readFileSync(new URL("../app/(app)/estudiante/page.tsx", import.meta.url), "utf8")
    expect(c).toMatch(/modoAuth\(\) === "demo" && <AvisoEjemplo/)
    expect(c).not.toMatch(/getEstudiante/)
  })
})
