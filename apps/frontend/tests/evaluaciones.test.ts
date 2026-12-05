import { existsSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { puedeAcceder } from "@/lib/access"
import { buscarRuta, esRutaPublica } from "@/lib/modules"
import {
  CODIGOS_EVALUACION,
  desfaseConViaje,
  desfaseServidor,
  esperaReintentoMs,
  faseTrasGuardar,
  formatoTemporizador,
  intentoCerrado,
  leerPuntos,
  normalizarTexto,
  problemaDeAdjunto,
  preguntaNoDisponible,
  textosEnviables,
  textosPorGuardar,
  TIPOS_PREGUNTA,
  mensajeErrorEvaluacion,
  preguntasPorGuardar,
  resumenEnvio,
  revisarDatosEvaluacion,
  revisarPregunta,
  segundosRestantes,
  sumarPuntos,
  textoAnuncioTiempo,
  textoResumenEnvio,
  textoTiempoRestante,
  umbralCruzado,
  validarDatosEvaluacion,
  validarPregunta,
  validarPreguntasEvaluacion,
  verdaderaDe,
  cuerpoPregunta,
  type DatosEvaluacion,
  type DatosPregunta,
  type IntentoEstudianteApi,
} from "@/lib/evaluaciones/tipos"

const raiz = process.cwd()
const pagina = (...partes: string[]) => existsSync(join(raiz, "app", "(app)", ...partes, "page.tsx"))
const matriculado = { situacion: { tienePostulaciones: false, tieneMatricula: true } }

describe("rutas de evaluaciones", () => {
  it("las dos rutas base dejaron de ser provisionales y tienen su página", () => {
    expect(buscarRuta("/tutor/evaluaciones")?.estado).toBe("implementada")
    expect(buscarRuta("/estudiante/evaluaciones")?.estado).toBe("implementada")
    expect(pagina("tutor", "evaluaciones")).toBe(true)
    expect(pagina("estudiante", "evaluaciones")).toBe(true)
  })

  const rutasTutor = [
    ["/tutor/evaluaciones/asig1", "tutor-evaluaciones-asignatura", ["tutor", "evaluaciones", "[asignaturaId]"]],
    ["/tutor/evaluaciones/asig1/banco", "tutor-evaluaciones-banco", ["tutor", "evaluaciones", "[asignaturaId]", "banco"]],
    ["/tutor/evaluaciones/asig1/eval1", "tutor-evaluaciones-detalle", ["tutor", "evaluaciones", "[asignaturaId]", "[evaluacionId]"]],
    ["/tutor/evaluaciones/asig1/eval1/intentos/int1", "tutor-evaluaciones-intento", ["tutor", "evaluaciones", "[asignaturaId]", "[evaluacionId]", "intentos", "[intentoId]"]],
  ] as const
  const rutasGestion = [
    ["/cursos/c1/evaluaciones", "cursos-evaluaciones", ["cursos", "[id]", "evaluaciones"]],
    ["/cursos/c1/evaluaciones/eval1", "cursos-evaluacion-detalle", ["cursos", "[id]", "evaluaciones", "[evaluacionId]"]],
    ["/cursos/c1/evaluaciones/eval1/intentos/int1", "cursos-evaluacion-intento", ["cursos", "[id]", "evaluaciones", "[evaluacionId]", "intentos", "[intentoId]"]],
  ] as const
  const rutasEstudiante = [
    ["/estudiante/evaluaciones/eval1", "estudiante-evaluaciones-detalle", ["estudiante", "evaluaciones", "[evaluacionId]"]],
    ["/estudiante/evaluaciones/eval1/intentos/int1", "estudiante-evaluaciones-intento", ["estudiante", "evaluaciones", "[evaluacionId]", "intentos", "[intentoId]"]],
  ] as const

  it.each(rutasTutor)("%s es solo del tutor y tiene su página", (ruta, id, carpeta) => {
    expect(buscarRuta(ruta)?.id).toBe(id)
    expect(buscarRuta(ruta)?.estado).toBe("implementada")
    expect(pagina(...carpeta)).toBe(true)
    expect(puedeAcceder(ruta, "tutor")).toBe(true)
    for (const rol of ["admin", "coordinador"] as const) expect(puedeAcceder(ruta, rol), rol).toBe(false)
    expect(puedeAcceder(ruta, "postulante", matriculado)).toBe(false)
    expect(esRutaPublica(ruta)).toBe(false)
  })

  it.each(rutasGestion)("%s es solo de la gestión (consulta) y tiene su página", (ruta, id, carpeta) => {
    expect(buscarRuta(ruta)?.id).toBe(id)
    expect(pagina(...carpeta)).toBe(true)
    expect(puedeAcceder(ruta, "admin")).toBe(true)
    expect(puedeAcceder(ruta, "coordinador")).toBe(true)
    expect(puedeAcceder(ruta, "tutor")).toBe(false)
    expect(puedeAcceder(ruta, "postulante", matriculado)).toBe(false)
  })

  it.each(rutasEstudiante)("%s es solo del estudiante con matrícula y tiene su página", (ruta, id, carpeta) => {
    expect(buscarRuta(ruta)?.id).toBe(id)
    expect(pagina(...carpeta)).toBe(true)
    expect(puedeAcceder(ruta, "postulante", matriculado)).toBe(true)
    // Un postulante sin matrícula no rinde evaluaciones.
    expect(puedeAcceder(ruta, "postulante", { situacion: { tienePostulaciones: true, tieneMatricula: false } })).toBe(false)
    for (const rol of ["admin", "coordinador", "tutor"] as const) expect(puedeAcceder(ruta, rol), rol).toBe(false)
  })

  it("las rutas base siguen el mismo reparto por rol", () => {
    expect(puedeAcceder("/tutor/evaluaciones", "tutor")).toBe(true)
    expect(puedeAcceder("/tutor/evaluaciones", "admin")).toBe(false)
    expect(puedeAcceder("/estudiante/evaluaciones", "postulante", matriculado)).toBe(true)
    expect(puedeAcceder("/estudiante/evaluaciones", "tutor")).toBe(false)
  })

  it("no son comodines: segmentos raros no se registran", () => {
    for (const ruta of ["/tutor/evaluaciones/a/b/c", "/tutor/evaluaciones/..", "/tutor/evaluaciones/a/banco/x", "/cursos/c1/evaluaciones/a/b", "/cursos/c1/evaluaciones/..", "/estudiante/evaluaciones/a/b", "/estudiante/evaluaciones/a/intentos", "/estudiante/evaluaciones/A B"]) {
      expect(buscarRuta(ruta), ruta).toBeUndefined()
    }
  })
})

const opcion = (texto: string, correcta = false) => ({ texto, correcta })
const pregunta = (parcial: Partial<DatosPregunta> = {}): DatosPregunta => ({
  tipo: "seleccion_unica",
  enunciado: "¿Cuál es la capital de Ecuador?",
  temaId: null,
  opciones: [opcion("Quito", true), opcion("Guayaquil"), opcion("Cuenca")],
  verdadera: null,
  ...parcial,
})

describe("validación del editor de preguntas", () => {
  it("una pregunta de selección única válida pasa", () => {
    expect(validarPregunta(pregunta())).toBeNull()
  })

  it("selección única: exactamente una correcta", () => {
    expect(revisarPregunta(pregunta({ opciones: [opcion("A"), opcion("B")] }))?.campo).toBe("opciones")
    expect(validarPregunta(pregunta({ opciones: [opcion("A", true), opcion("B", true)] }))).toMatch(/exactamente una/)
  })

  it("selección múltiple: al menos una correcta, y admite varias", () => {
    expect(validarPregunta(pregunta({ tipo: "seleccion_multiple", opciones: [opcion("A", true), opcion("B", true), opcion("C")] }))).toBeNull()
    expect(validarPregunta(pregunta({ tipo: "seleccion_multiple", opciones: [opcion("A"), opcion("B")] }))).toMatch(/al menos una/)
  })

  it("de 2 a 10 opciones", () => {
    expect(validarPregunta(pregunta({ opciones: [opcion("A", true)] }))).toMatch(/al menos 2/)
    const diez = Array.from({ length: 10 }, (_, i) => opcion(`Opción ${i + 1}`, i === 0))
    expect(validarPregunta(pregunta({ opciones: diez }))).toBeNull()
    expect(validarPregunta(pregunta({ opciones: [...diez, opcion("Opción 11")] }))).toMatch(/como mucho 10/)
  })

  it("las opciones llevan texto y no se repiten (sin distinguir mayúsculas)", () => {
    expect(validarPregunta(pregunta({ opciones: [opcion("A", true), opcion("  ")] }))).toMatch(/necesita texto/)
    expect(validarPregunta(pregunta({ opciones: [opcion("Quito", true), opcion(" quito ")] }))).toMatch(/repetirse/)
  })

  it("verdadero o falso: solo «verdadera» y sin opciones", () => {
    expect(validarPregunta(pregunta({ tipo: "verdadero_falso", opciones: [], verdadera: true }))).toBeNull()
    expect(validarPregunta(pregunta({ tipo: "verdadero_falso", opciones: [], verdadera: false }))).toBeNull()
    expect(revisarPregunta(pregunta({ tipo: "verdadero_falso", opciones: [], verdadera: null }))?.campo).toBe("verdadera")
    expect(revisarPregunta(pregunta({ tipo: "verdadero_falso", verdadera: true }))?.campo).toBe("opciones")
    expect(revisarPregunta(pregunta({ verdadera: true }))?.campo).toBe("verdadera")
  })

  it("el enunciado es obligatorio y tiene tope; el tipo debe existir", () => {
    expect(revisarPregunta(pregunta({ enunciado: "   " }))?.campo).toBe("enunciado")
    expect(validarPregunta(pregunta({ enunciado: "x".repeat(5001) }))).toMatch(/5\.000/)
    expect(revisarPregunta({ ...pregunta(), tipo: "otra" })?.campo).toBe("tipo")
    expect(validarPregunta(null)).not.toBeNull()
  })

  it("el motivo, si se escribe, tiene de 3 a 500 caracteres", () => {
    expect(validarPregunta(pregunta({ motivo: "ok" }))).toMatch(/motivo/i)
    expect(validarPregunta(pregunta({ motivo: "Corregir enunciado" }))).toBeNull()
  })

  it("el cuerpo de verdadero o falso viaja solo con «verdadera»; el de selección, con opciones recortadas", () => {
    expect(cuerpoPregunta(pregunta({ tipo: "verdadero_falso", opciones: [], verdadera: false }))).toEqual({ tipo: "verdadero_falso", enunciado: "¿Cuál es la capital de Ecuador?", temaId: null, verdadera: false })
    const c = cuerpoPregunta(pregunta({ opciones: [opcion(" Quito ", true), opcion("Cuenca")], temaId: "t1", motivo: " Ajuste " }))
    expect(c).toMatchObject({ temaId: "t1", opciones: [{ texto: "Quito", correcta: true }, { texto: "Cuenca", correcta: false }], motivo: "Ajuste" })
    expect(c).not.toHaveProperty("verdadera")
  })

  it("el selector del banco ofrece las abiertas", () => {
    expect(TIPOS_PREGUNTA).toEqual(expect.arrayContaining(["respuesta_corta", "respuesta_larga"]))
  })

  it("una abierta sin adjuntos ni respuesta modelo es válida y viaja con adjuntos nulos", () => {
    const abierta = pregunta({ tipo: "respuesta_larga", opciones: [], adjuntos: null, respuestaModelo: "" })
    expect(validarPregunta(abierta)).toBeNull()
    const c = cuerpoPregunta(abierta)
    expect(c).toMatchObject({ tipo: "respuesta_larga", adjuntos: null, respuestaModelo: null })
    expect(c).not.toHaveProperty("opciones")
    expect(c).not.toHaveProperty("verdadera")
  })

  it("una abierta con adjuntos: formatos ordenados, tamaño y cantidad", () => {
    const abierta = pregunta({ tipo: "respuesta_corta", opciones: [], adjuntos: { formatos: ["png", "pdf"], tamanoMaximoMb: 20, maxArchivos: 5 }, respuestaModelo: " Quito " })
    expect(validarPregunta(abierta)).toBeNull()
    expect(cuerpoPregunta(abierta)).toMatchObject({ adjuntos: { formatos: ["pdf", "png"], tamanoMaximoMb: 20, maxArchivos: 5 }, respuestaModelo: "Quito" })
  })

  it("rechaza adjuntos mal configurados y respuesta modelo larga", () => {
    const base = { tipo: "respuesta_larga" as const, opciones: [] }
    expect(revisarPregunta(pregunta({ ...base, adjuntos: { formatos: [], tamanoMaximoMb: 5, maxArchivos: 1 } }))?.campo).toBe("adjuntos")
    expect(revisarPregunta(pregunta({ ...base, adjuntos: { formatos: ["zip"], tamanoMaximoMb: 5, maxArchivos: 1 } }))?.campo).toBe("adjuntos")
    expect(revisarPregunta(pregunta({ ...base, adjuntos: { formatos: ["pdf"], tamanoMaximoMb: 0, maxArchivos: 1 } }))?.campo).toBe("tamanoMaximoMb")
    expect(revisarPregunta(pregunta({ ...base, adjuntos: { formatos: ["pdf"], tamanoMaximoMb: 21, maxArchivos: 1 } }))?.campo).toBe("tamanoMaximoMb")
    expect(revisarPregunta(pregunta({ ...base, adjuntos: { formatos: ["pdf"], tamanoMaximoMb: 5, maxArchivos: 6 } }))?.campo).toBe("maxArchivos")
    expect(revisarPregunta(pregunta({ ...base, adjuntos: { formatos: ["pdf"], tamanoMaximoMb: 5, maxArchivos: 1.5 } }))?.campo).toBe("maxArchivos")
    expect(revisarPregunta(pregunta({ ...base, respuestaModelo: "x".repeat(5001) }))?.campo).toBe("respuestaModelo")
    expect(revisarPregunta(pregunta({ ...base, opciones: [opcion("A", true)] }))?.campo).toBe("opciones")
  })

  it("las cerradas no admiten adjuntos ni respuesta modelo", () => {
    expect(revisarPregunta(pregunta({ adjuntos: { formatos: ["pdf"], tamanoMaximoMb: 5, maxArchivos: 1 } }))?.campo).toBe("adjuntos")
    expect(revisarPregunta(pregunta({ respuestaModelo: "x" }))?.campo).toBe("adjuntos")
  })

  it("verdaderaDe recupera la respuesta de una pregunta de verdadero o falso", () => {
    expect(verdaderaDe({ tipo: "verdadero_falso", opciones: [{ id: "1", orden: 1, texto: "Verdadero", correcta: true }, { id: "2", orden: 2, texto: "Falso", correcta: false }] })).toBe(true)
    expect(verdaderaDe({ tipo: "verdadero_falso", opciones: [{ id: "1", orden: 1, texto: "Verdadero", correcta: false }, { id: "2", orden: 2, texto: "Falso", correcta: true }] })).toBe(false)
    expect(verdaderaDe({ tipo: "seleccion_unica", opciones: [] })).toBeNull()
  })
})

const evaluacion = (parcial: Partial<DatosEvaluacion> = {}): DatosEvaluacion => ({
  titulo: "Evaluación del módulo 1",
  instrucciones: null,
  fechaPublicacion: "2026-12-10T08:00",
  fechaApertura: "2026-12-11T08:00",
  fechaCierre: "2026-12-11T20:00",
  duracionMinutos: 60,
  intentosMaximos: 1,
  navegacion: "libre",
  ordenAleatorioPreguntas: false,
  ordenAleatorioOpciones: true,
  verRespuestas: "al_enviar",
  verAciertos: "al_enviar",
  verCorrectas: "al_cierre",
  ...parcial,
})

describe("validación de la configuración de la evaluación", () => {
  it("una configuración válida pasa", () => {
    expect(validarDatosEvaluacion(evaluacion(), false)).toBeNull()
  })

  it("fechas coherentes: publicación ≤ apertura < cierre", () => {
    expect(revisarDatosEvaluacion(evaluacion({ fechaApertura: "2026-12-09T08:00" }), false)?.campo).toBe("fechaApertura")
    expect(revisarDatosEvaluacion(evaluacion({ fechaCierre: "2026-12-11T08:00" }), false)?.campo).toBe("fechaCierre")
    expect(validarDatosEvaluacion(evaluacion({ fechaApertura: "2026-12-10T08:00" }), false)).toBeNull()
    expect(revisarDatosEvaluacion(evaluacion({ fechaCierre: "" }), false)?.campo).toBe("fechaCierre")
  })

  it("duración de 1 a 480 minutos e intentos de 1 a 10", () => {
    expect(validarDatosEvaluacion(evaluacion({ duracionMinutos: 0 }), false)).toMatch(/480/)
    expect(validarDatosEvaluacion(evaluacion({ duracionMinutos: 481 }), false)).toMatch(/480/)
    expect(validarDatosEvaluacion(evaluacion({ duracionMinutos: 480 }), false)).toBeNull()
    expect(validarDatosEvaluacion(evaluacion({ duracionMinutos: Number.NaN }), false)).toMatch(/duración/)
    expect(validarDatosEvaluacion(evaluacion({ intentosMaximos: 11 }), false)).toMatch(/1 a 10/)
    expect(validarDatosEvaluacion(evaluacion({ intentosMaximos: 1.5 }), false)).toMatch(/1 a 10/)
  })

  it("el título es obligatorio y la revisión usa los cuatro momentos", () => {
    expect(revisarDatosEvaluacion(evaluacion({ titulo: " " }), false)?.campo).toBe("titulo")
    expect(revisarDatosEvaluacion({ ...evaluacion(), verCorrectas: "siempre" }, false)?.campo).toBe("verCorrectas")
    for (const m of ["al_enviar", "al_cierre", "al_publicar", "nunca"] as const) expect(validarDatosEvaluacion(evaluacion({ verRespuestas: m }), false)).toBeNull()
  })

  it("el motivo es obligatorio solo cuando la evaluación ya está publicada", () => {
    expect(validarDatosEvaluacion(evaluacion(), true)).toMatch(/motivo/i)
    expect(validarDatosEvaluacion(evaluacion({ motivo: "Cambio de duración" }), true)).toBeNull()
  })
})

describe("preguntas de la evaluación", () => {
  it("puntos de 0,01 a 9.999,99 con hasta 2 decimales, leídos con coma o punto", () => {
    expect(leerPuntos("2,5")).toBe(2.5)
    expect(leerPuntos("1")).toBe(1)
    expect(leerPuntos("0,01")).toBe(0.01)
    for (const malo of ["", "0", "0,00", "1,234", "abc", "-1", "10000", "1,5,2"]) expect(leerPuntos(malo), malo).toBeNull()
  })

  it("sin repetidas, hasta 100 y con motivo si la evaluación está publicada", () => {
    expect(validarPreguntasEvaluacion([{ preguntaId: "a", puntos: 1, obligatoria: false }], false)).toBeNull()
    expect(validarPreguntasEvaluacion([{ preguntaId: "a", puntos: 1 }, { preguntaId: "a", puntos: 1 }], false)).toMatch(/dos veces/)
    expect(validarPreguntasEvaluacion(Array.from({ length: 101 }, (_, i) => ({ preguntaId: `p${i}`, puntos: 1 })), false)).toMatch(/100/)
    expect(validarPreguntasEvaluacion([{ preguntaId: "a", puntos: 0 }], false)).toMatch(/puntos/i)
    expect(validarPreguntasEvaluacion([], true)).toMatch(/motivo/i)
    expect(validarPreguntasEvaluacion([], true, "Quitar todas")).toBeNull()
  })

  it("la suma de puntos no arrastra errores de coma flotante", () => {
    expect(sumarPuntos([0.1, 0.2])).toBe(0.3)
    expect(sumarPuntos([1.1, 2.2, 3.3])).toBe(6.6)
  })
})

describe("temporizador de la rendición", () => {
  const limite = "2026-12-11T10:30:00.000Z"
  const servidor = Date.parse("2026-12-11T10:00:00.000Z")

  it("sin desfase, los segundos restantes son la diferencia con el límite", () => {
    expect(segundosRestantes(limite, 0, servidor)).toBe(1800)
    expect(segundosRestantes(limite, 0, servidor + 1_000)).toBe(1799)
  })

  it("el desfase corrige un reloj del navegador atrasado o adelantado", () => {
    // El navegador marca 10 minutos de menos que el servidor.
    const local = servidor - 600_000
    const desfase = desfaseServidor("2026-12-11T10:00:00.000Z", local)
    expect(desfase).toBe(600_000)
    expect(segundosRestantes(limite, desfase, local)).toBe(1800)
    // El navegador marca 5 minutos de más.
    const adelantado = servidor + 300_000
    const d2 = desfaseServidor("2026-12-11T10:00:00.000Z", adelantado)
    expect(d2).toBe(-300_000)
    expect(segundosRestantes(limite, d2, adelantado + 10_000)).toBe(1790)
  })

  it("redondea hacia arriba y nunca baja de cero", () => {
    expect(segundosRestantes(limite, 0, Date.parse(limite) - 1)).toBe(1)
    expect(segundosRestantes(limite, 0, Date.parse(limite))).toBe(0)
    expect(segundosRestantes(limite, 0, Date.parse(limite) + 60_000)).toBe(0)
    expect(segundosRestantes("no es una fecha", 0, servidor)).toBe(0)
  })

  it("un `ahora` ilegible no introduce desfase", () => {
    expect(desfaseServidor("basura", 123)).toBe(0)
  })

  it("formatea MM:SS y H:MM:SS", () => {
    expect(formatoTemporizador(0)).toBe("00:00")
    expect(formatoTemporizador(59)).toBe("00:59")
    expect(formatoTemporizador(61)).toBe("01:01")
    expect(formatoTemporizador(3600)).toBe("1:00:00")
    expect(formatoTemporizador(3725)).toBe("1:02:05")
    expect(formatoTemporizador(-5)).toBe("00:00")
  })

  it("avisa solo al cruzar los 5 y 1 minutos, una vez", () => {
    expect(umbralCruzado(301, 300)).toBe(300)
    expect(umbralCruzado(300, 299)).toBeNull()
    expect(umbralCruzado(61, 60)).toBe(60)
    expect(umbralCruzado(900, 899)).toBeNull()
    expect(umbralCruzado(100, 90)).toBeNull()
  })

  it("si una pestaña dormida salta varios umbrales, avisa el mayor", () => {
    expect(umbralCruzado(400, 50)).toBe(300)
    expect(umbralCruzado(200, 0)).toBe(60)
  })

  it("los textos del aviso y del tiempo para lectores de pantalla", () => {
    expect(textoAnuncioTiempo(300)).toBe("Quedan 5 minutos.")
    expect(textoAnuncioTiempo(60)).toBe("Queda 1 minuto.")
    expect(textoTiempoRestante(725)).toBe("12 minutos y 5 segundos")
    expect(textoTiempoRestante(3600)).toBe("1 hora")
    expect(textoTiempoRestante(0)).toBe("0 segundos")
    expect(textoTiempoRestante(61)).toBe("1 minuto y 1 segundo")
  })
})

describe("reloj y reintentos de la rendición", () => {
  it("el desfase usa el punto medio del viaje, no el instante en que llegó la respuesta", () => {
    // El servidor leyó 10:00:00.000 hacia la mitad de un viaje de 2 s (de 09:59:59.000 a 10:00:01.000 en el reloj local).
    const inicio = Date.parse("2026-12-11T09:59:59.000Z")
    const fin = Date.parse("2026-12-11T10:00:01.000Z")
    expect(desfaseConViaje("2026-12-11T10:00:00.000Z", inicio, fin)).toBe(0)
    expect(desfaseServidor("2026-12-11T10:00:00.000Z", fin)).toBe(-1000)
    // Un `ahora` viejo del SSR frente a la hidratación tardía daría un desfase enorme; con un viaje nuevo se corrige.
    expect(desfaseConViaje("2026-12-11T10:00:00.000Z", inicio + 5000, fin + 5000)).toBe(-5000)
  })

  it("la espera para reconsultar el cierre es 2, 4 y 8 s, y no pasa de 8", () => {
    expect([1, 2, 3, 4, 10].map(esperaReintentoMs)).toEqual([2000, 4000, 8000, 8000, 8000])
    expect(esperaReintentoMs(0)).toBe(2000)
  })

  it("tras guardar queda «pendiente» si se escribió algo mientras tanto", () => {
    expect(faseTrasGuardar({ p1: ["a"] }, { p1: ["a"] })).toBe("guardado")
    expect(faseTrasGuardar({ p1: ["a", "b"] }, { p1: ["a"] })).toBe("pendiente")
    expect(faseTrasGuardar({ p1: ["a"], p2: ["x"] }, { p1: ["a"] })).toBe("pendiente")
  })
})

describe("guardado de respuestas", () => {
  it("solo se envían las preguntas cuya respuesta cambió, sin importar el orden de las opciones", () => {
    expect(preguntasPorGuardar({ p1: ["a"], p2: ["b", "c"], p3: [] }, { p1: ["a"], p2: ["c", "b"], p3: [] })).toEqual([])
    expect(preguntasPorGuardar({ p1: ["a"], p2: ["b"] }, { p1: [], p2: ["b"] })).toEqual(["p1"])
    expect(preguntasPorGuardar({ p1: [] }, { p1: ["a"] })).toEqual(["p1"])
    expect(preguntasPorGuardar({ p9: ["z"] }, {})).toEqual(["p9"])
  })
})

describe("guardado del texto de las abiertas", () => {
  it("se normaliza como el servidor: sin espacios en los extremos", () => {
    expect(normalizarTexto("  Hola mundo \n")).toBe("Hola mundo")
  })

  it("solo se envían los textos que cambiaron de verdad", () => {
    expect(textosPorGuardar({ p1: "hola", p2: "  " }, { p1: " hola ", p2: "" })).toEqual([])
    expect(textosPorGuardar({ p1: "hola mundo" }, { p1: "hola" })).toEqual(["p1"])
    expect(textosPorGuardar({ p1: "" }, { p1: "algo" })).toEqual(["p1"])
    expect(textosPorGuardar({ p9: "nuevo" }, {})).toEqual(["p9"])
  })

  it("quedan cambios pendientes si el texto local difiere, aunque las opciones coincidan", () => {
    expect(faseTrasGuardar({ c: ["a"] }, { c: ["a"] }, { t: "x" }, { t: "" })).toBe("pendiente")
    expect(faseTrasGuardar({ c: ["a"] }, { c: ["a"] }, { t: "x" }, { t: "x" })).toBe("guardado")
  })

  it("un texto que supera el máximo no se envía ni impide guardar los demás", () => {
    const largo = "x".repeat(501)
    const r = textosEnviables({ a: "uno", b: largo, c: "tres" }, {}, (id) => (id === "b" ? 500 : 20000))
    expect(r).toEqual({ enviables: ["a", "c"], invalidos: ["b"] })
    expect(textosEnviables({ a: "uno" }, { a: "uno" }, () => 500)).toEqual({ enviables: [], invalidos: [] })
  })

  it("«pregunta-no-disponible» y «no-encontrado» se adoptan del servidor", () => {
    expect(preguntaNoDisponible("pregunta-no-disponible")).toBe(true)
    expect(preguntaNoDisponible("no-encontrado")).toBe(true)
    expect(preguntaNoDisponible("texto-demasiado-largo")).toBe(false)
    expect(preguntaNoDisponible(undefined)).toBe(false)
  })
})

describe("adjuntos de una respuesta abierta", () => {
  const config = { formatos: ["pdf", "png"], tamanoMaximoMb: 2, maxArchivos: 2 }
  it("acepta un archivo que cumple los límites", () => {
    expect(problemaDeAdjunto({ name: "Informe.PDF", size: 1024 }, config, 1)).toBeNull()
  })
  it("rechaza formato, tamaño y cantidad", () => {
    expect(problemaDeAdjunto({ name: "datos.xlsx", size: 1024 }, config, 0)).toMatch(/formato/)
    expect(problemaDeAdjunto({ name: "sin-extension", size: 1024 }, config, 0)).toMatch(/formato/)
    expect(problemaDeAdjunto({ name: "a.pdf", size: 3 * 1024 * 1024 }, config, 0)).toMatch(/2 MB/)
    expect(problemaDeAdjunto({ name: "a.pdf", size: 0 }, config, 0)).toMatch(/vacío/)
    expect(problemaDeAdjunto({ name: "a.pdf", size: 10 }, config, 2)).toMatch(/máximo de 2/)
  })
})

const intento = (parcial: Partial<IntentoEstudianteApi>): Pick<IntentoEstudianteApi, "totalPreguntas" | "respondidas" | "preguntas" | "navegacion" | "preguntaActual"> => ({
  navegacion: "libre",
  preguntaActual: null,
  totalPreguntas: 4,
  respondidas: 3,
  preguntas: [],
  ...parcial,
})
const q = (orden: number, obligatoria: boolean, respondida: boolean) => ({ id: `p${orden}`, orden, tipo: "seleccion_unica" as const, enunciado: "?", puntos: 1, obligatoria, opciones: [], respondida })

describe("resumen del diálogo de envío", () => {
  it("cuenta respondidas y sin responder", () => {
    const r = resumenEnvio(intento({}))
    expect(r).toMatchObject({ total: 4, respondidas: 3, sinResponder: 1, puedeEnviar: true })
    expect(textoResumenEnvio(r)).toBe("3 preguntas respondidas y 1 sin responder de 4.")
    expect(textoResumenEnvio(resumenEnvio(intento({ respondidas: 1, totalPreguntas: 1 })))).toBe("1 pregunta respondida y 0 sin responder de 1.")
  })

  it("una obligatoria sin responder bloquea el envío y se lista por posición", () => {
    const r = resumenEnvio(intento({ preguntas: [q(1, true, true), q(2, true, false), q(3, false, false), q(4, true, false)], respondidas: 1 }))
    expect(r.obligatoriasSinResponder).toEqual([2, 4])
    expect(r.puedeEnviar).toBe(false)
    expect(r.sinResponder).toBe(3)
  })

  it("las no obligatorias sin responder no bloquean", () => {
    const r = resumenEnvio(intento({ preguntas: [q(1, false, false), q(2, false, true)], totalPreguntas: 2, respondidas: 1 }))
    expect(r.puedeEnviar).toBe(true)
    expect(r.sinResponder).toBe(1)
  })

  it("D-208: en secuencial avisa cuántas quedan sin ver y solo bloquean las obligatorias vistas", () => {
    const r = resumenEnvio(intento({ navegacion: "secuencial", preguntaActual: 2, totalPreguntas: 5, respondidas: 1, preguntas: [q(2, true, false)] }))
    expect(r.sinVer).toBe(3)
    expect(r.sinResponder).toBe(4)
    expect(r.obligatoriasSinResponder).toEqual([2])
    expect(r.puedeEnviar).toBe(false)
    expect(resumenEnvio(intento({ navegacion: "secuencial", preguntaActual: 5, totalPreguntas: 5, respondidas: 2, preguntas: [q(5, false, false)] })).sinVer).toBe(0)
    expect(resumenEnvio(intento({})).sinVer).toBe(0)
  })

  it("no cuenta más respondidas que preguntas", () => {
    expect(resumenEnvio(intento({ respondidas: 9 })).sinResponder).toBe(0)
  })
})

describe("mensajes de error", () => {
  it("traduce los códigos del backend y deja pasar el mensaje de los desconocidos", () => {
    expect(mensajeErrorEvaluacion("tiempo-agotado", "x")).toMatch(/tiempo del intento terminó/)
    expect(mensajeErrorEvaluacion("obligatoria-sin-responder", "x")).toMatch(/obligatoria/)
    expect(mensajeErrorEvaluacion("codigo-nuevo", "Mensaje del servidor")).toBe("Mensaje del servidor")
    expect(CODIGOS_EVALUACION).toEqual(expect.arrayContaining(["evaluacion-con-intentos", "ya-actualizada", "tema-duplicado", "intentos-agotados"]))
  })

  it("traduce todos los códigos que emite el backend de evaluaciones", () => {
    // Lista tomada de apps/backend/src/evaluaciones (servicios y DTO): si el backend añade uno, se añade aquí y a MENSAJES_ERROR.
    const backend = [
      "cierre-pasado", "correctas-requeridas", "correcta-unica", "curso-no-iniciado", "demasiadas-preguntas", "enunciado-vacio",
      "estructura-no-editable", "evaluacion-cerrada", "evaluacion-con-historial", "evaluacion-con-intentos", "evaluaciones-solo-lectura",
      "evaluacion-no-abierta", "evaluacion-sin-preguntas", "fecha-invalida", "fechas-incoherentes", "fechas-no-editables", "intento-finalizado",
      "intentos-agotados", "intentos-no-reducibles", "misma-asignatura", "motivo-obligatorio", "navegacion-libre", "nombre-vacio", "no-publicada",
      "obligatoria-sin-responder", "obligatorias-sin-responder", "opciones-excedidas", "opciones-insuficientes", "opciones-invalidas",
      "opciones-no-admitidas", "opciones-repetidas", "opcion-vacia", "pregunta-archivada", "pregunta-invalida", "pregunta-no-disponible",
      "pregunta-repetida", "respuesta-requerida", "sin-preguntas", "solo-borrador", "tema-duplicado", "tema-invalido", "tiempo-agotado",
      "tipo-no-editable", "titulo-vacio", "ultima-pregunta", "ya-actualizada", "ya-publicada", "ya-visible",
    ]
    for (const c of backend) expect(mensajeErrorEvaluacion(c, "sin traducir"), c).not.toBe("sin traducir")
  })

  it("el tiempo agotado y el intento finalizado se tratan como intento cerrado", () => {
    expect(intentoCerrado("tiempo-agotado")).toBe(true)
    expect(intentoCerrado("intento-finalizado")).toBe(true)
    expect(intentoCerrado("obligatoria-sin-responder")).toBe(false)
  })
})
