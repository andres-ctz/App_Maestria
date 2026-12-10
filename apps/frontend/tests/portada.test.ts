import { NextRequest } from "next/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { proxy } from "@/proxy"
import { COOKIE_ROL, COOKIE_SESION, COOKIE_SESION_BACKEND } from "@/lib/auth/constants"
import { serializarSesion } from "@/lib/auth/sesion"
import { esRutaPublica, buscarRuta, titulosPorSegmento } from "@/lib/modules"
import { plazoDe } from "@/lib/convocatorias/plazo"
import type { ConvocatoriaPublica } from "@/lib/convocatorias/tipos"
import { accionDeTecla, indiceDestino, indiceMasCercano, limitesDeDesplazamiento } from "@/lib/portada/carrusel"
import { pasosRecorrido, preguntas, testimonios } from "@/lib/portada/contenido"
import { deltaDeTeclaPaso, limitarPaso, moverPaso, pasoPorProgreso, progresoDePista, progresoParaPaso } from "@/lib/portada/recorrido"
import { convocatoriasVigentes, duracionEnSemanas, programasDelCatalogo, resumirCatalogo } from "@/lib/portada/resumen"
import { seccionActiva, seccionesPortada } from "@/lib/portada/secciones"

afterEach(() => vi.unstubAllEnvs())

const pedir = (cookies: Record<string, string> = {}) =>
  new NextRequest("http://localhost:3000/", { headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") } })

const destino = (r: Response) => r.headers.get("location")

describe("proxy: «/» en modo demostración", () => {
  it("sin sesión deja pasar y muestra la portada", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("AUTH_BACKEND_URL", "")
    const r = proxy(pedir())
    expect(r.status).toBe(200)
    expect(destino(r)).toBeNull()
    expect(r.headers.get("x-middleware-next")).toBe("1")
  })

  it("con una cookie que no es sesión válida también muestra la portada", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("AUTH_BACKEND_URL", "")
    expect(proxy(pedir({ [COOKIE_SESION]: "no-existe:admin" })).headers.get("x-middleware-next")).toBe("1")
  })

  it("con sesión redirige al panel del rol", () => {
    vi.stubEnv("NODE_ENV", "development")
    vi.stubEnv("AUTH_BACKEND_URL", "")
    const r = proxy(pedir({ [COOKIE_SESION]: serializarSesion("u-admin", "admin") }))
    expect(r.status).toBe(307)
    expect(destino(r)).toBe("http://localhost:3000/usuarios")
  })

  it("en producción sin AUTH_DEMO una cookie fabricada no crea sesión: se ve la portada", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("AUTH_DEMO", "")
    vi.stubEnv("AUTH_BACKEND_URL", "")
    const r = proxy(pedir({ [COOKIE_SESION]: serializarSesion("u-admin", "admin") }))
    expect(r.headers.get("x-middleware-next")).toBe("1")
  })
})

describe("proxy: «/» con el backend", () => {
  const API = "http://localhost:3001/api/v1"

  it("sin sesión muestra la portada", () => {
    vi.stubEnv("AUTH_BACKEND_URL", API)
    expect(proxy(pedir()).headers.get("x-middleware-next")).toBe("1")
  })

  it("con sesión y rol redirige al panel del rol", () => {
    vi.stubEnv("AUTH_BACKEND_URL", API)
    const r = proxy(pedir({ [COOKIE_SESION_BACKEND]: "tok", [COOKIE_ROL]: "admin" }))
    expect(r.status).toBe(307)
    expect(destino(r)).toBe("http://localhost:3000/usuarios")
  })

  it("con token pero sin rol válido sigue yendo al acceso", () => {
    vi.stubEnv("AUTH_BACKEND_URL", API)
    expect(destino(proxy(pedir({ [COOKIE_SESION_BACKEND]: "tok" })))).toBe("http://localhost:3000/login")
  })

  it("el resto de rutas privadas sigue pidiendo sesión", () => {
    vi.stubEnv("AUTH_BACKEND_URL", API)
    const r = proxy(new NextRequest("http://localhost:3000/dashboard"))
    expect(destino(r)).toBe("http://localhost:3000/login?next=%2Fdashboard")
  })
})

describe("registro de la portada", () => {
  it("«/» es pública y está registrada", () => {
    expect(esRutaPublica("/")).toBe(true)
    expect(buscarRuta("/")?.id).toBe("portada")
  })

  it("no ensucia los títulos de las migas", () => {
    expect(Object.keys(titulosPorSegmento)).not.toContain("undefined")
  })
})

describe("recorrido: paso activo", () => {
  it("limita y mueve el paso sin dar la vuelta", () => {
    expect(limitarPaso(-3, 7)).toBe(0)
    expect(limitarPaso(12, 7)).toBe(6)
    expect(moverPaso(0, 7, -1)).toBe(0)
    expect(moverPaso(3, 7, 1)).toBe(4)
    expect(moverPaso(6, 7, 1)).toBe(6)
  })

  it("el progreso del desplazamiento reparte los pasos en tramos iguales", () => {
    expect(pasoPorProgreso(0, 7)).toBe(0)
    expect(pasoPorProgreso(0.14, 7)).toBe(0)
    expect(pasoPorProgreso(0.15, 7)).toBe(1)
    expect(pasoPorProgreso(0.5, 7)).toBe(3)
    expect(pasoPorProgreso(1, 7)).toBe(6)
    expect(pasoPorProgreso(Number.NaN, 7)).toBe(0)
  })

  it("llevar la página al centro del tramo de un paso devuelve ese mismo paso", () => {
    for (let i = 0; i < 7; i++) expect(pasoPorProgreso(progresoParaPaso(i, 7), 7)).toBe(i)
  })

  it("el progreso de la pista queda entre 0 y 1 y respeta el tope", () => {
    // Pista de 3000 px con 600 px fijos: 2400 px de recorrido; el contenido se fija a 96 px del borde.
    expect(progresoDePista(500, 3000, 600, 96)).toBe(0)
    expect(progresoDePista(96, 3000, 600, 96)).toBe(0)
    expect(progresoDePista(96 - 1200, 3000, 600, 96)).toBeCloseTo(0.5)
    expect(progresoDePista(-5000, 3000, 600, 96)).toBe(1)
    expect(progresoDePista(0, 600, 600, 96)).toBe(0)
  })

  it("las flechas izquierda y derecha cambian de paso; las demás teclas no", () => {
    expect(deltaDeTeclaPaso("ArrowLeft")).toBe(-1)
    expect(deltaDeTeclaPaso("ArrowRight")).toBe(1)
    expect(deltaDeTeclaPaso("ArrowDown")).toBeNull()
    expect(deltaDeTeclaPaso("Enter")).toBeNull()
  })

  it("el contenido tiene los siete pasos del proceso, con identificadores únicos y lo que se necesita", () => {
    expect(pasosRecorrido).toHaveLength(7)
    expect(new Set(pasosRecorrido.map((p) => p.id)).size).toBe(7)
    expect(pasosRecorrido[0].titulo).toMatch(/cuenta/i)
    expect(pasosRecorrido[6].titulo).toMatch(/matricula/i)
    for (const p of pasosRecorrido) {
      expect(p.necesitas.length, p.id).toBeGreaterThan(0)
      expect(p.corto.length, p.id).toBeLessThanOrEqual(12)
    }
    expect(pasosRecorrido[3].necesitas.join(" ")).toMatch(/identidad.*título de tercer nivel.*hoja de vida/i)
  })
})

describe("carrusel", () => {
  it("la diapositiva actual es la de inicio más cercano", () => {
    const inicios = [0, 300, 620, 940]
    expect(indiceMasCercano(0, inicios)).toBe(0)
    expect(indiceMasCercano(140, inicios)).toBe(0)
    expect(indiceMasCercano(170, inicios)).toBe(1)
    expect(indiceMasCercano(5000, inicios)).toBe(3)
    expect(indiceMasCercano(10, [])).toBe(0)
  })

  it("se detiene en los extremos o da la vuelta si es circular", () => {
    expect(indiceDestino(0, 4, -1)).toBe(0)
    expect(indiceDestino(3, 4, 1)).toBe(3)
    expect(indiceDestino(3, 4, 1, true)).toBe(0)
    expect(indiceDestino(0, 4, -1, true)).toBe(3)
    expect(indiceDestino(1, 4, 1)).toBe(2)
    expect(indiceDestino(0, 0, 1)).toBe(0)
  })

  it("el teclado: flechas, Inicio y Fin; el resto se ignora", () => {
    expect(accionDeTecla("ArrowRight")).toEqual({ tipo: "mover", delta: 1 })
    expect(accionDeTecla("ArrowLeft")).toEqual({ tipo: "mover", delta: -1 })
    expect(accionDeTecla("Home")).toEqual({ tipo: "inicio" })
    expect(accionDeTecla("End")).toEqual({ tipo: "fin" })
    expect(accionDeTecla("Tab")).toBeNull()
    expect(accionDeTecla("ArrowUp")).toBeNull()
  })

  it("los botones se deshabilitan en los extremos del desplazamiento", () => {
    expect(limitesDeDesplazamiento(0, 600, 1800)).toEqual({ anterior: false, siguiente: true })
    expect(limitesDeDesplazamiento(500, 600, 1800)).toEqual({ anterior: true, siguiente: true })
    expect(limitesDeDesplazamiento(1200, 600, 1800)).toEqual({ anterior: true, siguiente: false })
    expect(limitesDeDesplazamiento(0, 600, 600)).toEqual({ anterior: false, siguiente: false })
  })

  it("hay testimonios y preguntas de muestra", () => {
    expect(testimonios.length).toBeGreaterThan(1)
    expect(preguntas.length).toBeGreaterThan(3)
  })
})

describe("barra: sección activa", () => {
  const posiciones = (...arriba: number[]) => seccionesPortada.map((s, i) => ({ id: s.id, arriba: arriba[i] }))

  it("arriba de todo no hay sección activa", () => {
    expect(seccionActiva(posiciones(900, 1800, 2800, 4200), 360)).toBeNull()
  })

  it("marca la última sección cuyo borde ya pasó la línea de lectura", () => {
    expect(seccionActiva(posiciones(300, 1400, 2400, 3800), 360)).toBe("institucion")
    expect(seccionActiva(posiciones(-1200, 100, 1400, 2800), 360)).toBe("convocatorias")
    expect(seccionActiva(posiciones(-4000, -3000, -1500, 200), 360)).toBe("preguntas")
  })

  it("las anclas de la barra son las cuatro secciones pedidas", () => {
    expect(seccionesPortada.map((s) => s.etiqueta)).toEqual(["Institución", "Convocatorias", "Cómo postular", "Preguntas"])
  })
})

function convocatoria(extra: Partial<ConvocatoriaPublica> & { id: string }): ConvocatoriaPublica {
  return {
    nombre: "Curso preparatorio",
    descripcion: null,
    informacionPublica: null,
    programa: { codigo: "MIS", nombre: "Maestría en Ingeniería de Software", modalidad: "presencial", facultad: { id: "f1", nombre: "Facultad de Ingeniería" } },
    periodo: { codigo: "2026-II", nombre: "Período 2026-II" },
    aperturaPostulaciones: "2026-12-01",
    cierrePostulaciones: "2026-12-22",
    fechaInicio: "2026-12-29",
    fechaFin: "2027-02-26",
    cupos: 25,
    estado: "abierta",
    admitePostulaciones: true,
    requisitos: [],
    documentos: [],
    ...extra,
  }
}

describe("datos de la portada", () => {
  const a = convocatoria({ id: "a", cierrePostulaciones: "2026-12-30", cupos: 10 })
  const b = convocatoria({ id: "b", cierrePostulaciones: "2026-12-22", cupos: 25 })
  const p = convocatoria({ id: "p", estado: "proximamente", aperturaPostulaciones: "2027-01-08", programa: { codigo: "MGP", nombre: "Maestría en Gestión Pública", modalidad: "hibrida", facultad: { id: "f2", nombre: "Facultad de Ciencias Sociales" } } })
  const c = convocatoria({ id: "c", estado: "cerrada" })

  it("las vigentes son las abiertas (la que cierra antes primero) y luego las próximas; las cerradas no salen", () => {
    expect(convocatoriasVigentes([c, p, a, b]).map((x) => x.id)).toEqual(["b", "a", "p"])
  })

  it("las cifras salen del catálogo", () => {
    expect(resumirCatalogo([a, b, p, c])).toEqual({ abiertas: 2, cupos: 35, programas: 2, facultades: 2 })
    expect(resumirCatalogo([])).toEqual({ abiertas: 0, cupos: 0, programas: 0, facultades: 0 })
  })

  it("los programas del catálogo son reales y, si no hay catálogo, son de muestra", () => {
    const reales = programasDelCatalogo([a, p])
    expect(reales.map((x) => x.codigo).sort()).toEqual(["MGP", "MIS"])
    expect(reales.every((x) => x.real)).toBe(true)
    expect(reales.find((x) => x.codigo === "MGP")?.modalidad).toBe("Híbrida")
    const muestra = programasDelCatalogo([])
    expect(muestra.length).toBeGreaterThan(0)
    expect(muestra.every((x) => !x.real)).toBe(true)
  })

  it("la duración se da en semanas", () => {
    expect(duracionEnSemanas("2026-12-29", "2027-02-26")).toBe("8 semanas")
    expect(duracionEnSemanas("2026-12-29", "2026-12-30")).toBe("1 semana")
  })

  it("el plazo compartido con el catálogo cuenta los días hasta el cierre", () => {
    expect(plazoDe(b, "2026-12-14")).toMatchObject({ numero: 8, texto: "días para el cierre" })
    expect(plazoDe(b, "2026-12-21")).toMatchObject({ numero: 1, texto: "día para el cierre" })
    expect(plazoDe(b, "2026-12-22")).toMatchObject({ numero: null, texto: "Cierra hoy" })
    expect(plazoDe(p, "2027-01-01")).toMatchObject({ numero: 7, texto: "días para la apertura" })
  })
})
