import { beforeEach, describe, expect, it, vi } from "vitest"

const llamar = vi.hoisted(() => vi.fn())
vi.mock("@/lib/api/servidor", () => ({ llamarApi: llamar, enviarApi: vi.fn() }))

import { porRevisar } from "@/lib/evaluaciones/api"
import { rutaBackendArchivoRespuesta, rutaBackendArchivoRetroalimentacionEvaluacion } from "@/lib/evaluaciones/rutas-api"
import { SUBIDAS } from "@/lib/actividades/rutas-api"
import {
  CODIGOS_CON_MENSAJE_DEL_SERVIDOR,
  aCalificacionEvaluacionDetalle,
  aCalificacionesDeEvaluacion,
  aEvaluacionEstudiante,
  aIntentoDetalleTutor,
  aIntentoEstudiante,
  aMisEvaluaciones,
  aPorRevisar,
  aPregunta,
  aResultadoNoRendida,
  esAbierta,
  etiquetaBloqueoPublicacion,
  etiquetaEstadoCalificacion,
  etiquetaMotivoPorRevisar,
  etiquetaTipo,
  exigeMotivoPuntuacion,
  interpretarRespuestaSubidaEvaluacion,
  leerPuntosManuales,
  longitudTexto,
  maximoDeTexto,
  mensajeErrorEvaluacion,
  urlDescargaRespuesta,
  urlDescargaRetroalimentacionEvaluacion,
  validarCalificacionEvaluacion,
  validarPuntuacion,
  type CalificacionesDeEvaluacionApi,
  type EvaluacionEstudianteApi,
  type IntentoDetalleTutorApi,
  type IntentoEstudianteApi,
  type MisEvaluacionesApi,
  type PreguntaApi,
} from "@/lib/evaluaciones/tipos"

const nada = <T>(x: unknown) => x as T

describe("bandeja «Por revisar» (D-216, D-220)", () => {
  beforeEach(() => llamar.mockReset())

  it("lee GET /tutor/por-revisar y no la ruta retirada", async () => {
    llamar.mockResolvedValue({ ok: true, datos: { entregas: [{ entregaId: "e1" }], evaluaciones: [{ evaluacionId: "v1" }] } })
    const r = await porRevisar()
    expect(llamar).toHaveBeenCalledWith("/tutor/por-revisar")
    expect(r).toMatchObject({ ok: true, datos: { entregas: [{ entregaId: "e1" }], evaluaciones: [{ evaluacionId: "v1" }] } })
  })

  it("propaga el error sin adaptar", async () => {
    llamar.mockResolvedValue({ ok: false, estado: 404, error: "no-encontrado", mensaje: "x" })
    expect(await porRevisar()).toMatchObject({ ok: false, estado: 404 })
  })

  it("el adaptador tolera listas ausentes o nulas", () => {
    expect(aPorRevisar(nada({}))).toEqual({ entregas: [], evaluaciones: [] })
    expect(aPorRevisar(nada({ entregas: null, evaluaciones: null }))).toEqual({ entregas: [], evaluaciones: [] })
  })

  it("los motivos de la bandeja de evaluaciones tienen etiqueta", () => {
    for (const m of ["abiertas-sin-revisar", "sin-calificar", "sin-rendir", "intento-posterior"] as const) expect(etiquetaMotivoPorRevisar[m]).toBeTruthy()
  })
})

describe("adaptadores de la fase B con datos vacíos o nulos", () => {
  it("pregunta del banco: adjuntos y respuesta modelo ausentes quedan en null", () => {
    const p = aPregunta(nada<PreguntaApi>({ id: "p1", opciones: null, versiones: [{ numero: 1, opciones: null }] }))
    expect(p).toMatchObject({ adjuntos: null, respuestaModelo: null, opciones: [] })
    expect(p.versiones?.[0]).toMatchObject({ adjuntos: null, respuestaModelo: null, opciones: [] })
  })

  it("pregunta abierta: conserva la configuración de adjuntos y tolera formatos nulos", () => {
    expect(aPregunta(nada<PreguntaApi>({ opciones: [], adjuntos: { formatos: ["pdf"], tamanoMaximoMb: 5, maxArchivos: 2 }, respuestaModelo: "Modelo" })).adjuntos).toEqual({ formatos: ["pdf"], tamanoMaximoMb: 5, maxArchivos: 2 })
    expect(aPregunta(nada<PreguntaApi>({ opciones: [], adjuntos: { formatos: null, tamanoMaximoMb: 5, maxArchivos: 2 } })).adjuntos?.formatos).toEqual([])
  })

  it("detalle del intento del tutor: listas, permisos y calificación por defecto", () => {
    const { intento } = aIntentoDetalleTutor(nada<{ intento: IntentoDetalleTutorApi }>({ intento: { id: "i1", preguntas: null } }))
    expect(intento).toMatchObject({ preguntas: [], calificacionesPublicadas: false, permisos: { revisar: false }, calificacion: null })
    const { intento: con } = aIntentoDetalleTutor(
      nada<{ intento: IntentoDetalleTutorApi }>({ intento: { preguntas: [{ id: "q1", tipo: "respuesta_larga", elegidas: null, opciones: null, adjuntos: null, historial: null, adjuntosPermitidos: { formatos: null } }] } }),
    )
    expect(con.preguntas[0]).toMatchObject({ elegidas: [], opciones: [], adjuntos: [], historial: [], texto: null, respuestaModelo: null, puntuacion: null, puntosEfectivos: null, correcta: null })
    expect(con.preguntas[0].adjuntosPermitidos?.formatos).toEqual([])
  })

  it("calificaciones de la evaluación: sin cuerpo útil devuelve ceros y permisos cerrados", () => {
    const c = aCalificacionesDeEvaluacion(nada<CalificacionesDeEvaluacionApi>({ estudiantes: null }))
    expect(c.estudiantes).toEqual([])
    expect(c.publicadasEn).toBeNull()
    expect(c.permisos).toEqual({ calificar: false, registrarNoRendida: false, publicar: false, bloqueoPublicacion: null, avisoSoloLectura: null })
    expect(c.resumen).toMatchObject({ total: 0, calificada: 0, no_rendida: 0, sin_rendir: 0 })
    expect(c.publicacion).toEqual({ calificaciones: 0, sinCalificar: 0, intentosEnCurso: 0 })
  })

  it("calificaciones de la evaluación: cada estudiante recibe listas y banderas por defecto", () => {
    const c = aCalificacionesDeEvaluacion(
      nada<CalificacionesDeEvaluacionApi>({
        permisos: { calificar: true },
        estudiantes: [{ matriculaId: "m1", intentos: null, calificacion: { id: "c1", archivos: null } }, { matriculaId: "m2", calificacion: null }],
      }),
    )
    expect(c.permisos.calificar).toBe(true)
    expect(c.permisos.publicar).toBe(false)
    expect(c.estudiantes[0]).toMatchObject({ intentos: [], intentoPreseleccionadoId: null, hayIntentoPosterior: false })
    expect(c.estudiantes[0].calificacion?.archivos).toEqual([])
    expect(c.estudiantes[1].calificacion).toBeNull()
  })

  it("detalle de la calificación y resultado de «No rendida»", () => {
    const d = aCalificacionEvaluacionDetalle(nada({ calificacion: { id: "c1", archivos: null, historial: null } }))
    expect(d.calificacion).toMatchObject({ archivos: [], historial: [] })
    const r = aResultadoNoRendida(nada({ registradas: 2, omitidas: 0, calificaciones: {} }))
    expect(r).toMatchObject({ registradas: 2, omitidas: 0 })
    expect(r.calificaciones.estudiantes).toEqual([])
  })

  it("estudiante: nota nula hasta publicar y calificación sin archivos", () => {
    const m = aMisEvaluaciones(nada<MisEvaluacionesApi>({ cursos: [{ evaluaciones: [{ id: "e1" }] }] }))
    expect(m.cursos[0].evaluaciones[0].nota).toBeNull()
    const e = aEvaluacionEstudiante(nada<EvaluacionEstudianteApi>({ id: "e1", intentos: null }))
    expect(e).toMatchObject({ nota: null, intentos: [], calificacion: null })
    const con = aEvaluacionEstudiante(nada<EvaluacionEstudianteApi>({ calificacion: { calificacionId: "c1", archivos: null, nota: 80 } }))
    expect(con.calificacion?.archivos).toEqual([])
  })

  it("estudiante: el intento sin resultado ni adjuntos queda coherente y no inventa campos ocultos", () => {
    const i = aIntentoEstudiante(
      nada<IntentoEstudianteApi>({
        preguntas: [
          { id: "q1", opciones: null, respuesta: { opcionIds: null, guardadoEn: {} } },
          { id: "q2", opciones: [], adjuntosPermitidos: { formatos: null, tamanoMaximoMb: 2, maxArchivos: 1 } },
          { id: "q3", opciones: [], respuesta: null },
        ],
      }),
    )
    expect(i.resultado).toBeNull()
    expect(i.revision).toEqual({ respuestas: false, aciertos: false, correctas: false })
    expect(i.preguntas[0].respuesta).toMatchObject({ opcionIds: [], texto: null, adjuntos: [] })
    expect(i.preguntas[1].adjuntosPermitidos?.formatos).toEqual([])
    expect("adjuntosPermitidos" in i.preguntas[0]).toBe(false)
    expect(i.preguntas[2].respuesta).toBeNull()
  })
})

describe("textos de las preguntas abiertas", () => {
  it("longitudTexto cuenta puntos de código, no unidades UTF-16, tras recortar", () => {
    expect(longitudTexto("")).toBe(0)
    expect(longitudTexto("   ")).toBe(0)
    expect(longitudTexto("  hola  ")).toBe(4)
    expect("😀".length).toBe(2)
    expect(longitudTexto("😀")).toBe(1)
    expect(longitudTexto("a😀😀b")).toBe(4)
    expect(longitudTexto("\n\t á \n")).toBe(1)
  })

  it("los límites son 500 (corta) y 20.000 (larga), y 500 emojis caben en una corta", () => {
    expect(maximoDeTexto("respuesta_corta")).toBe(500)
    expect(maximoDeTexto("respuesta_larga")).toBe(20_000)
    const emojis = "😀".repeat(500)
    expect(emojis.length).toBe(1000)
    expect(longitudTexto(emojis) <= maximoDeTexto("respuesta_corta")).toBe(true)
    expect(longitudTexto(emojis + "x") > maximoDeTexto("respuesta_corta")).toBe(true)
    expect(longitudTexto(" " + "a".repeat(20_000) + " ") <= maximoDeTexto("respuesta_larga")).toBe(true)
    expect(longitudTexto("a".repeat(20_001)) > maximoDeTexto("respuesta_larga")).toBe(true)
  })

  it("esAbierta distingue los tipos y todos tienen etiqueta", () => {
    expect(esAbierta("respuesta_corta")).toBe(true)
    expect(esAbierta("respuesta_larga")).toBe(true)
    expect(esAbierta("seleccion_unica")).toBe(false)
    expect(esAbierta("verdadero_falso")).toBe(false)
    expect(etiquetaTipo.respuesta_corta).toBe("Respuesta corta")
    expect(etiquetaTipo.respuesta_larga).toBe("Respuesta larga")
  })
})

describe("exigeMotivoPuntuacion (D-199, D-223, D-197)", () => {
  it("cerrada: siempre, respondida o no, publicadas o no", () => {
    for (const tipo of ["seleccion_unica", "seleccion_multiple", "verdadero_falso"] as const)
      for (const respondida of [true, false])
        for (const publicadas of [true, false]) expect(exigeMotivoPuntuacion(tipo, respondida, publicadas), `${tipo} ${respondida} ${publicadas}`).toBe(true)
  })

  it("abierta sin responder: siempre", () => {
    for (const tipo of ["respuesta_corta", "respuesta_larga"] as const)
      for (const publicadas of [true, false]) expect(exigeMotivoPuntuacion(tipo, false, publicadas)).toBe(true)
  })

  it("abierta respondida: solo con las calificaciones publicadas", () => {
    expect(exigeMotivoPuntuacion("respuesta_corta", true, false)).toBe(false)
    expect(exigeMotivoPuntuacion("respuesta_larga", true, false)).toBe(false)
    expect(exigeMotivoPuntuacion("respuesta_corta", true, true)).toBe(true)
    expect(exigeMotivoPuntuacion("respuesta_larga", true, true)).toBe(true)
  })
})

describe("puntuación manual y calificación", () => {
  it("leerPuntosManuales admite coma o punto, desde 0 hasta el máximo, con 2 decimales", () => {
    expect(leerPuntosManuales("0", 5)).toBe(0)
    expect(leerPuntosManuales("2,5", 5)).toBe(2.5)
    expect(leerPuntosManuales(" 5 ", 5)).toBe(5)
    expect(leerPuntosManuales("5.01", 5)).toBeNull()
    expect(leerPuntosManuales("1,234", 5)).toBeNull()
    expect(leerPuntosManuales("-1", 5)).toBeNull()
    expect(leerPuntosManuales("", 5)).toBeNull()
    expect(leerPuntosManuales("abc", 5)).toBeNull()
  })

  it("validarPuntuacion: rango, comentario y motivo", () => {
    expect(validarPuntuacion({ puntos: 0, comentario: null }, 5, false)).toBeNull()
    expect(validarPuntuacion({ puntos: 5, comentario: "Bien" }, 5, false)).toBeNull()
    expect(validarPuntuacion({ puntos: 5.5, comentario: null }, 5, false)).toMatch(/0 a 5/)
    expect(validarPuntuacion({ puntos: -1, comentario: null }, 5, false)).toMatch(/0 a 5/)
    expect(validarPuntuacion({ puntos: 1.234, comentario: null }, 5, false)).toMatch(/2 decimales/)
    expect(validarPuntuacion({ puntos: Number.NaN, comentario: null }, 5, false)).toMatch(/0 a 5/)
    expect(validarPuntuacion({ puntos: 1, comentario: "x".repeat(2001) }, 5, false)).toMatch(/2\.?000/)
    expect(validarPuntuacion({ puntos: 1, comentario: "x".repeat(2000) }, 5, false)).toBeNull()
    expect(validarPuntuacion({ puntos: 1, comentario: null }, 5, true)).toMatch(/motivo/)
    expect(validarPuntuacion({ puntos: 1, comentario: null, motivo: "ab" }, 5, true)).toMatch(/motivo/)
    expect(validarPuntuacion({ puntos: 1, comentario: null, motivo: "Ajuste" }, 5, true)).toBeNull()
    expect(validarPuntuacion({ puntos: 1, comentario: null, motivo: "ab" }, 5, false)).toMatch(/3 a 500/)
    expect(validarPuntuacion(null, 5, false)).toMatch(/no son válidos/)
  })

  it("validarCalificacionEvaluacion: intento, retroalimentación y motivo", () => {
    expect(validarCalificacionEvaluacion({ intentoId: "i1", retroalimentacion: null }, false)).toBeNull()
    expect(validarCalificacionEvaluacion({ intentoId: "../x", retroalimentacion: null }, false)).toMatch(/intento/)
    expect(validarCalificacionEvaluacion({ intentoId: "i1", retroalimentacion: "x".repeat(5001) }, false)).toMatch(/5\.?000/)
    expect(validarCalificacionEvaluacion({ intentoId: "i1", retroalimentacion: "x".repeat(5000) }, false)).toBeNull()
    expect(validarCalificacionEvaluacion({ intentoId: "i1", retroalimentacion: null }, true)).toMatch(/motivo/)
    expect(validarCalificacionEvaluacion({ intentoId: "i1", retroalimentacion: null, motivo: "Cambio de intento" }, true)).toBeNull()
    expect(validarCalificacionEvaluacion(undefined, false)).toMatch(/no son válidos/)
  })
})

describe("etiquetas de la fase B", () => {
  it("todo estado y bloqueo de publicación tiene texto", () => {
    for (const e of ["sin_rendir", "en_curso", "por_revisar", "sin_calificar", "calificada", "no_rendida"] as const) expect(etiquetaEstadoCalificacion[e]).toBeTruthy()
    for (const b of ["no-publicada", "ya-publicadas", "evaluacion-no-cerrada", "intentos-en-curso", "estudiantes-sin-calificar", "sin-calificaciones"] as const) expect(etiquetaBloqueoPublicacion[b]).toBeTruthy()
  })
})

describe("mensajes de error de la fase B", () => {
  it("traduce los códigos estáticos que emite el backend de la fase B", () => {
    // Tomados de apps/backend/src/evaluaciones (calificaciones, rendición, banco) y de archivos/subida.
    const estaticos = [
      "adjuntos-no-admitidos", "adjuntos-no-permitidos", "formato-invalido", "formatos-requeridos", "respuesta-modelo-no-admitida",
      "texto-no-admitido", "texto-requerido", "opciones-requeridas", "archivo-vacio", "formato-no-permitido", "tipo-incoherente",
      "firma-incoherente", "archivo-malicioso", "demasiados-archivos", "intento-invalido", "intento-en-curso", "sujeto-invalido", "no-rendida",
      "ya-rindio", "ya-calificada", "evaluacion-no-publicada", "evaluacion-no-cerrada", "calificaciones-solo-lectura",
      "calificaciones-ya-publicadas", "sin-calificaciones", "metodo-no-permitido", "longitud-invalida", "archivos-requeridos",
    ]
    for (const c of estaticos) expect(mensajeErrorEvaluacion(c, "sin traducir"), c).not.toBe("sin traducir")
  })

  it("los códigos con un dato del servidor muestran el mensaje del backend, no uno fijo", () => {
    for (const c of CODIGOS_CON_MENSAJE_DEL_SERVIDOR) expect(mensajeErrorEvaluacion(c, "Hasta 500 caracteres"), c).toBe("Hasta 500 caracteres")
  })
})

describe("respuesta de las subidas de evaluaciones", () => {
  it("2xx con cuerpo es éxito", () => {
    expect(interpretarRespuestaSubidaEvaluacion(200, { adjuntos: [] })).toEqual({ ok: true, datos: { adjuntos: [] } })
  })

  it("respeta el mensaje del backend, que trae el tope de la pregunta", () => {
    const r = interpretarRespuestaSubidaEvaluacion(413, { error: "archivo-grande", mensaje: "El archivo supera el tamaño máximo de esta pregunta (5 MB)." })
    expect(r).toMatchObject({ ok: false, estado: 413, error: "archivo-grande", mensaje: "El archivo supera el tamaño máximo de esta pregunta (5 MB)." })
  })

  it("un 413 de multer sin mensaje y demasiados archivos se traducen", () => {
    expect(interpretarRespuestaSubidaEvaluacion(413, { message: "File too large" })).toMatchObject({ error: "archivo-grande", mensaje: expect.stringMatching(/tamaño máximo/) })
    expect(interpretarRespuestaSubidaEvaluacion(400, { message: "Too many files" })).toMatchObject({ error: "demasiados-archivos" })
  })

  it("el corte de la subida (504) no se confunde con el tiempo del intento", () => {
    const r = interpretarRespuestaSubidaEvaluacion(504, { error: "tiempo-agotado", mensaje: "x" })
    expect(r).toMatchObject({ ok: false, estado: 504 })
    expect(r.ok === false && r.mensaje).toMatch(/subida/)
  })

  it("cuerpo ilegible: mensaje genérico", () => {
    expect(interpretarRespuestaSubidaEvaluacion(500, null)).toMatchObject({ ok: false, error: "", mensaje: expect.stringMatching(/No se pudo completar/) })
  })
})

describe("rutas de descarga de las evaluaciones por rol", () => {
  it("el archivo de una respuesta usa el prefijo del rol activo", () => {
    expect(rutaBackendArchivoRespuesta("tutor", "i1", "f1")).toBe("/tutor/intentos-evaluacion/i1/archivos/f1")
    expect(rutaBackendArchivoRespuesta("postulante", "i1", "f1")).toBe("/mi-curso/evaluaciones/intentos/i1/archivos/f1")
    expect(rutaBackendArchivoRespuesta("admin", "i1", "f1")).toBe("/intentos-evaluacion/i1/archivos/f1")
    expect(rutaBackendArchivoRespuesta("coordinador", "i1", "f1")).toBe("/intentos-evaluacion/i1/archivos/f1")
  })

  it("el archivo de la retroalimentación usa el prefijo del rol activo", () => {
    expect(rutaBackendArchivoRetroalimentacionEvaluacion("tutor", "c1", "f1")).toBe("/tutor/calificaciones-evaluacion/c1/archivos/f1")
    expect(rutaBackendArchivoRetroalimentacionEvaluacion("postulante", "c1", "f1")).toBe("/mi-curso/evaluaciones/calificaciones/c1/archivos/f1")
    expect(rutaBackendArchivoRetroalimentacionEvaluacion("admin", "c1", "f1")).toBe("/calificaciones-evaluacion/c1/archivos/f1")
    expect(rutaBackendArchivoRetroalimentacionEvaluacion("coordinador", "c1", "f1")).toBe("/calificaciones-evaluacion/c1/archivos/f1")
  })

  it("un rol desconocido no tiene ruta", () => {
    expect(rutaBackendArchivoRespuesta("otro" as never, "i1", "f1")).toBeNull()
    expect(rutaBackendArchivoRetroalimentacionEvaluacion("otro" as never, "c1", "f1")).toBeNull()
  })

  it("ids con formato inválido no producen ruta (sin recorrido de directorios)", () => {
    for (const mal of ["../x", "a/b", "a%2Fb", "a b", "", "a".repeat(41), undefined, null, 5]) {
      for (const rol of ["tutor", "postulante", "admin"] as const) {
        expect(rutaBackendArchivoRespuesta(rol, mal, "f1"), `${rol} ${String(mal)}`).toBeNull()
        expect(rutaBackendArchivoRespuesta(rol, "i1", mal), `${rol} ${String(mal)}`).toBeNull()
        expect(rutaBackendArchivoRetroalimentacionEvaluacion(rol, mal, "f1"), `${rol} ${String(mal)}`).toBeNull()
        expect(rutaBackendArchivoRetroalimentacionEvaluacion(rol, "c1", mal), `${rol} ${String(mal)}`).toBeNull()
      }
    }
  })

  it("los enlaces del navegador apuntan a /descargas/evaluaciones y escapan los ids", () => {
    expect(urlDescargaRespuesta("i1", "f1")).toBe("/descargas/evaluaciones/intentos/i1/f1")
    expect(urlDescargaRetroalimentacionEvaluacion("c1", "f1")).toBe("/descargas/evaluaciones/calificaciones/c1/f1")
    expect(urlDescargaRespuesta("a/b", "c d")).toBe("/descargas/evaluaciones/intentos/a%2Fb/c%20d")
  })
})

describe("subidas de evaluaciones (lista cerrada)", () => {
  it("la respuesta a una pregunta abierta es solo del estudiante, con intento y pregunta", () => {
    expect(SUBIDAS["respuesta-evaluacion"].roles).toEqual(["postulante"])
    expect(SUBIDAS["respuesta-evaluacion"].ids).toBe(2)
    expect(SUBIDAS["respuesta-evaluacion"].ruta(["i1", "p1"])).toBe("/mi-curso/evaluaciones/intentos/i1/respuestas/p1/archivos")
  })

  it("la retroalimentación de la calificación es solo del tutor y va a la calificación", () => {
    expect(SUBIDAS["retro-evaluacion"].roles).toEqual(["tutor"])
    expect(SUBIDAS["retro-evaluacion"].ids).toBe(1)
    expect(SUBIDAS["retro-evaluacion"].ruta(["c1"])).toBe("/tutor/calificaciones-evaluacion/c1/retroalimentacion/archivos")
  })

  it("un archivo por petición: el tope es el tamaño máximo más el margen del multipart (21 MB con 20 MB)", () => {
    expect(SUBIDAS["respuesta-evaluacion"].maxBytes).toBe(SUBIDAS.adjunto.maxBytes)
    expect(SUBIDAS["retro-evaluacion"].maxBytes).toBe(SUBIDAS.adjunto.maxBytes)
    expect(SUBIDAS["respuesta-evaluacion"].maxBytes).toBeGreaterThan(SUBIDAS["respuesta-evaluacion"].maxBytes - 1024 * 1024)
  })

  it("los ids de la ruta se escapan", () => {
    expect(SUBIDAS["respuesta-evaluacion"].ruta(["a/b", "c d"])).toBe("/mi-curso/evaluaciones/intentos/a%2Fb/respuestas/c%20d/archivos")
  })
})
