import { describe, expect, it } from "vitest"
import {
  contarSinRendir,
  etiquetaIntentoCalificacion,
  exigeMotivoCalificacion,
  intentoElegible,
  intentoInicialCalificacion,
  puedeCalificarEstudiante,
  puedeRegistrarNoRendida,
  puntosATexto,
  puntosInicialesPregunta,
  puntuacionSinCambios,
  razonIntentoNoElegible,
  textoBloqueoPublicacion,
  textoNotaFinal,
  tienePlazoExtendido,
  textoPuntosPregunta,
} from "@/lib/evaluaciones/calificacion"
import { etiquetaBloqueoPublicacion, leerPuntosManuales, type BloqueoPublicacion, type IntentoDeCalificacionApi } from "@/lib/evaluaciones/tipos"

const fecha = { iso: "2026-12-01T15:00:00.000Z", texto: "01/12/2026 10:00", local: "2026-12-01T10:00" }
const intento = (o: Partial<IntentoDeCalificacionApi> = {}): IntentoDeCalificacionApi => ({
  id: "i1",
  numero: 1,
  estado: "finalizado",
  finalizadoEn: fecha,
  notaAutomatica: 80,
  puntosEfectivos: 8,
  pendientes: 0,
  notaFinal: 80,
  cuenta: false,
  ...o,
})

describe("puntos de la revisión", () => {
  it("escribe con coma y se lee con coma o punto", () => {
    expect(puntosATexto(1.5)).toBe("1,5")
    expect(puntosATexto(2)).toBe("2")
    expect(leerPuntosManuales(puntosATexto(1.25), 5)).toBe(1.25)
    expect(leerPuntosManuales("1.25", 5)).toBe(1.25)
    expect(leerPuntosManuales("5,01", 5)).toBeNull()
    expect(leerPuntosManuales("1,255", 5)).toBeNull()
  })

  it("propone los puntos actuales: la puntuación manual o los efectivos de una cerrada (D-227)", () => {
    expect(puntosInicialesPregunta({ tipo: "seleccion_unica", puntuacion: null, puntosEfectivos: 2 })).toBe("2")
    expect(puntosInicialesPregunta({ tipo: "respuesta_larga", puntuacion: null, puntosEfectivos: null })).toBe("")
    expect(puntosInicialesPregunta({ tipo: "respuesta_larga", puntuacion: { puntos: 3.5 } as never, puntosEfectivos: 3.5 })).toBe("3,5")
  })

  it("resume los puntos de una pregunta, pendiente o no", () => {
    expect(textoPuntosPregunta({ puntosEfectivos: 3, puntos: 5, pendiente: false })).toBe("3 de 5 pts")
    expect(textoPuntosPregunta({ puntosEfectivos: null, puntos: 5, pendiente: true })).toBe("Pendiente · 5 pts")
  })

  it("detecta una puntuación sin cambios", () => {
    const q = { puntuacion: { puntos: 2, comentario: "Bien" } as never }
    expect(puntuacionSinCambios(q, 2, " Bien ")).toBe(true)
    expect(puntuacionSinCambios(q, 2.5, "Bien")).toBe(false)
    expect(puntuacionSinCambios(q, 2, "")).toBe(false)
    expect(puntuacionSinCambios({ puntuacion: null }, 0, "")).toBe(false)
  })
})

describe("intento que cuenta", () => {
  it("solo se elige un intento finalizado y con las abiertas revisadas (D-211)", () => {
    expect(intentoElegible(intento())).toBe(true)
    expect(intentoElegible(intento({ pendientes: 2, notaFinal: null }))).toBe(false)
    expect(intentoElegible(intento({ estado: "en_curso", pendientes: null, notaFinal: null }))).toBe(false)
  })

  it("explica por qué un intento no se puede elegir", () => {
    expect(razonIntentoNoElegible(intento())).toBeNull()
    expect(razonIntentoNoElegible(intento({ estado: "en_curso", pendientes: null, notaFinal: null }))).toBe("sigue en curso")
    expect(razonIntentoNoElegible(intento({ pendientes: 1, notaFinal: null }))).toBe("tiene 1 pregunta abierta sin revisar")
    expect(razonIntentoNoElegible(intento({ pendientes: 3, notaFinal: null }))).toBe("tiene 3 preguntas abiertas sin revisar")
    expect(etiquetaIntentoCalificacion(intento({ pendientes: 3, notaFinal: null }))).toContain("no disponible: tiene 3 preguntas abiertas sin revisar")
    expect(etiquetaIntentoCalificacion(intento({ cuenta: true }))).toContain("(el que cuenta)")
  })

  it("arranca con el que cuenta, si no con el preseleccionado, y nunca con uno bloqueado", () => {
    const a = intento({ id: "a", numero: 1 })
    const b = intento({ id: "b", numero: 2 })
    const c = intento({ id: "c", numero: 3, pendientes: 1, notaFinal: null })
    const calificacion = (intentoId: string) => ({ intentoId }) as never
    expect(intentoInicialCalificacion({ intentos: [a, b, c], intentoPreseleccionadoId: "b", calificacion: null })).toBe("b")
    expect(intentoInicialCalificacion({ intentos: [a, b, c], intentoPreseleccionadoId: "b", calificacion: calificacion("a") })).toBe("a")
    expect(intentoInicialCalificacion({ intentos: [a, b, c], intentoPreseleccionadoId: "c", calificacion: null })).toBe("")
    expect(intentoInicialCalificacion({ intentos: [c], intentoPreseleccionadoId: null, calificacion: null })).toBe("")
  })

  it("«Pendiente de revisión» cuando no hay nota final", () => {
    expect(textoNotaFinal(null)).toBe("Pendiente de revisión")
    expect(textoNotaFinal(85.5)).toBe("85,5 de 100")
  })
})

describe("motivo al calificar", () => {
  it("calificación nueva: solo con las notas publicadas", () => {
    expect(exigeMotivoCalificacion({ tieneCalificacion: false, cambiaIntento: false, publicadas: false })).toBe(false)
    expect(exigeMotivoCalificacion({ tieneCalificacion: false, cambiaIntento: false, publicadas: true })).toBe(true)
  })

  it("calificación existente: al cambiar el intento (D-198) o tras publicar (D-197)", () => {
    expect(exigeMotivoCalificacion({ tieneCalificacion: true, cambiaIntento: false, publicadas: false })).toBe(false)
    expect(exigeMotivoCalificacion({ tieneCalificacion: true, cambiaIntento: true, publicadas: false })).toBe(true)
    expect(exigeMotivoCalificacion({ tieneCalificacion: true, cambiaIntento: false, publicadas: true })).toBe(true)
  })
})

describe("estudiantes y publicación", () => {
  it("puede calificar con intentos y sin «No rendida»", () => {
    expect(puedeCalificarEstudiante({ intentos: [], calificacion: null })).toBe(false)
    expect(puedeCalificarEstudiante({ intentos: [intento()], calificacion: null })).toBe(true)
    expect(puedeCalificarEstudiante({ intentos: [intento()], calificacion: { noRendida: true } as never })).toBe(false)
  })

  it("«No rendida» solo a quien no rindió y con la evaluación cerrada (D-216)", () => {
    expect(puedeRegistrarNoRendida({ estado: "sin_rendir" }, { registrarNoRendida: true })).toBe(true)
    expect(puedeRegistrarNoRendida({ estado: "sin_rendir" }, { registrarNoRendida: false })).toBe(false)
    expect(puedeRegistrarNoRendida({ estado: "sin_calificar" }, { registrarNoRendida: true })).toBe(false)
    expect(contarSinRendir([{ estado: "sin_rendir" }, { estado: "calificada" }, { estado: "sin_rendir" }])).toBe(2)
  })

  it("cada bloqueo de la publicación tiene su texto; sin bloqueo no hay texto", () => {
    const bloqueos = Object.keys(etiquetaBloqueoPublicacion) as BloqueoPublicacion[]
    expect(bloqueos).toHaveLength(8)
    for (const b of bloqueos) expect(textoBloqueoPublicacion(b)).toBe(etiquetaBloqueoPublicacion[b])
    expect(textoBloqueoPublicacion("intentos-en-curso")).toMatch(/intentos en curso/)
    expect(textoBloqueoPublicacion(null)).toBeNull()
  })
})

describe("«Plazo abierto hasta…» solo con extensión individual (I3)", () => {
  const general = { iso: "2026-12-10T15:00:00.000Z" }
  it("con el cierre general vigente para todos no se muestra", () => {
    expect(tienePlazoExtendido({ plazoAbierto: true, cierreEfectivo: { ...fecha, iso: general.iso } }, general)).toBe(false)
  })
  it("con un cierre efectivo posterior al general sí", () => {
    expect(tienePlazoExtendido({ plazoAbierto: true, cierreEfectivo: { ...fecha, iso: "2026-12-12T15:00:00.000Z" } }, general)).toBe(true)
  })
  it("sin plazo abierto o sin cierre no se muestra", () => {
    expect(tienePlazoExtendido({ plazoAbierto: false, cierreEfectivo: { ...fecha, iso: "2026-12-12T15:00:00.000Z" } }, general)).toBe(false)
    expect(tienePlazoExtendido({ plazoAbierto: true, cierreEfectivo: null }, general)).toBe(false)
  })
})
