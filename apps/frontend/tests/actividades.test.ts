import { describe, expect, it } from "vitest"
import { actividadGestion, actividadTutor, asignaturaTutor, cursoActividades, entregaTutor, entregasGestion, entregasTutor, indiceTutor, miActividad, misActividades } from "./fixtures/actividades-backend"
import {
  ACCEPT_ENTREGA,
  CODIGOS_CONOCIDOS,
  aActividadEstudiante,
  aActividadTutor,
  aActividadesDeAsignatura,
  aActividadesDeCurso,
  aDetalleEntrega,
  aEntregasDeActividad,
  aIndiceActividades,
  aMisActividades,
  ahoraLocalEcuador,
  diasHasta,
  esFechaHoraLocal,
  etiquetaCampo,
  etiquetaRegistro,
  extensionPermitida,
  fechaLocalLegible,
  idValido,
  interpretarRespuestaSubida,
  mensajeErrorActividad,
  motivoValido,
  problemaDeArchivo,
  proximasEntregas,
  tamanoLegible,
  textoMotivoSinEntrega,
  textoVencimiento,
  urlDescargaAdjunto,
  urlDescargaIntento,
  validarArchivosEntrega,
  validarDatosActividad,
  type ActividadEstudianteApi,
  type ActividadTutorApi,
  type ActividadesDeAsignaturaApi,
  type ActividadesDeCursoApi,
  type DatosActividad,
  type DetalleEntregaApi,
  type EntregasDeActividadApi,
  type IndiceActividadesApi,
  type MisActividadesApi,
} from "@/lib/actividades/tipos"

const como = <T>(x: unknown) => x as T

describe("adaptadores con respuestas reales del backend", () => {
  it("el índice del tutor conserva cursos y asignaturas", () => {
    const r = aIndiceActividades(como<IndiceActividadesApi>(indiceTutor))
    expect(r.cursos[0].estado).toBe("en_curso")
    expect(r.cursos[0].asignaturas[0]).toMatchObject({ nombre: "Redacción Académica", totalActividades: 1, totalPublicadas: 1 })
  })

  it("las actividades de una asignatura traen fechas con texto DD/MM/AAAA HH:mm y conjuntos disponibles", () => {
    const r = aActividadesDeAsignatura(como<ActividadesDeAsignaturaApi>(asignaturaTutor))
    expect(r.actividades[0].fechaVencimiento.texto).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/)
    expect(r.actividades[0].fechaVencimiento.local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    expect(r.conjuntosDisponibles.map((c) => c.nombre)).toContain("Grupos de lectura")
  })

  it("el detalle del tutor trae permisos, historial y registro de disponibilidad", () => {
    const a = aActividadTutor(como<{ actividad: ActividadTutorApi }>(actividadTutor).actividad)
    expect(a.permisos).toMatchObject({ gestion: true, motivoObligatorio: true, fechas: false, publicar: false, borrar: false })
    expect(a.historial.map((h) => h.version)).toEqual([2, 1])
    expect(a.historial[1].campos).toContain("fechaVencimiento")
    expect(a.registroDisponibilidad.map((r) => r.tipo)).toEqual(expect.arrayContaining(["abierta", "publicada"]))
    expect(a.adjuntos).toEqual([])
  })

  it("el resumen de entregas distingue sujetos, intentos, retirado y grupo archivado", () => {
    const r = aEntregasDeActividad(como<EntregasDeActividadApi>(entregasTutor))
    expect(r.totales).toEqual({ esperados: 1, entregaron: 1, faltan: 0 })
    expect(r.sujetos[0]).toMatchObject({ tipo: "estudiante", estado: "entregada", intentosUsados: 1, intentosPermitidos: 2, retirado: false, grupoArchivado: false })
    expect(r.sujetos[0].ultimoEnvio?.numero).toBe(1)
    expect(r.sinGrupo).toEqual([])
  })

  it("el detalle de una entrega trae intentos con archivos y quién cargó", () => {
    const { entrega } = aDetalleEntrega(como<DetalleEntregaApi>(entregaTutor))
    expect(entrega.intentos[0]).toMatchObject({ numero: 1, comentario: "Mi entrega" })
    expect(entrega.intentos[0].archivos[0]).toMatchObject({ nombre: "prueba.pdf", formato: "pdf" })
    expect(entrega.intentos[0].enviadoPor.correo).toMatch(/@correo\.example$/)
    expect(entrega.intentos[0].integrantes).toEqual([])
  })

  it("las actividades del estudiante traen estado, intentos restantes y «actualizadaEn» nulo si no se editó", () => {
    const r = aMisActividades(como<MisActividadesApi>(misActividades))
    const a = r.cursos[0].asignaturas[0].actividades[0]
    expect(a).toMatchObject({ estado: "entregada", puedeEntregar: true, intentosUsados: 1, intentosRestantes: 1, motivoSinEntrega: null, actualizadaEn: null })
    expect(r.cursos[0].matriculaId).toBeTruthy()
  })

  it("el detalle del estudiante trae sus intentos y solo adjuntos vigentes", () => {
    const a = aActividadEstudiante(como<{ actividad: ActividadEstudianteApi }>(miActividad).actividad)
    expect(a.intentos).toHaveLength(1)
    expect(a.miGrupo).toBeNull()
    expect(a.curso.soloLectura).toBe(false)
  })

  it("la consulta de gestión es de solo lectura y sin permisos", () => {
    const a = aActividadTutor(como<{ actividad: ActividadTutorApi }>(actividadGestion).actividad)
    expect(a.soloLectura).toBe(true)
    expect(Object.values(a.permisos).every((v) => v === false)).toBe(true)
    const c = aActividadesDeCurso(como<ActividadesDeCursoApi>(cursoActividades))
    expect(c.asignaturas.flatMap((x) => x.actividades)).toHaveLength(1)
    expect(aEntregasDeActividad(como<EntregasDeActividadApi>(entregasGestion)).totales.entregaron).toBe(1)
  })

  it("tolera listas ausentes sin romper", () => {
    expect(aMisActividades(como<MisActividadesApi>({})).cursos).toEqual([])
    expect(aIndiceActividades(como<IndiceActividadesApi>({ cursos: [{ id: "c" }] })).cursos[0].asignaturas).toEqual([])
    const a = aActividadTutor(como<ActividadTutorApi>({ id: "a" }))
    expect([a.adjuntos, a.avisos, a.historial, a.registroDisponibilidad]).toEqual([[], [], [], []])
    const e = aEntregasDeActividad(como<EntregasDeActividadApi>({ totales: { esperados: 0, entregaron: 0, faltan: 0 } }))
    expect([e.sujetos, e.sinGrupo, e.gruposPorDebajoDelMinimo]).toEqual([[], [], []])
    expect(aActividadEstudiante(como<ActividadEstudianteApi>({ id: "x" })).intentos).toEqual([])
  })

  it("una entrega grupal conserva integrantes, retirado y grupo archivado", () => {
    const r = aEntregasDeActividad(
      como<EntregasDeActividadApi>({
        actividad: {},
        totales: { esperados: 1, entregaron: 0, faltan: 1 },
        sujetos: [{ tipo: "grupo", grupoId: "g1", nombre: "Grupo 1", integrantes: [{ nombres: "Ana", apellidos: "Pérez", correo: "ana@correo.example" }], estado: "pendiente", intentosUsados: 0, intentosPermitidos: 2, retirado: true, grupoArchivado: true }],
      }),
    )
    expect(r.sujetos[0]).toMatchObject({ retirado: true, grupoArchivado: true, ultimoEnvio: null })
    expect(r.sujetos[0].integrantes).toHaveLength(1)
  })
})

describe("fechas en hora de Ecuador", () => {
  it("«Fecha elegida» pasa de AAAA-MM-DDTHH:mm a DD/MM/AAAA HH:mm", () => {
    expect(fechaLocalLegible("2026-12-05T13:29")).toBe("05/12/2026 13:29")
    expect(fechaLocalLegible("")).toBe("")
    expect(fechaLocalLegible("2026-12-05")).toBe("")
  })

  it("valida fechas-hora reales", () => {
    expect(esFechaHoraLocal("2026-12-05T13:29")).toBe(true)
    for (const x of ["2026-02-30T10:00", "2026-12-05T25:00", "2026-12-05T13:29:00", "2026-12-05T13:29Z", "2026-12-05 13:29", "", null, 5]) expect(esFechaHoraLocal(x), String(x)).toBe(false)
  })

  it("ahora se expresa en Guayaquil (UTC-5), también al cruzar el día y el año", () => {
    expect(ahoraLocalEcuador(new Date("2026-12-02T18:24:00Z"))).toBe("2026-12-02T13:24")
    expect(ahoraLocalEcuador(new Date("2027-01-01T04:59:00Z"))).toBe("2026-12-31T23:59")
    expect(ahoraLocalEcuador(new Date("2027-01-01T05:00:00Z"))).toBe("2027-01-01T00:00")
  })

  it("los días que faltan se cuentan por día de Ecuador, no por horas de 24", () => {
    const ahora = new Date("2026-12-02T23:00:00Z") // 02/12 18:00 en Guayaquil
    expect(diasHasta("2026-12-03T04:59:00Z", ahora)).toBe(0) // 02/12 23:59 en Guayaquil
    expect(diasHasta("2026-12-03T05:00:00Z", ahora)).toBe(1) // 03/12 00:00
    expect(diasHasta("2026-12-01T20:00:00Z", ahora)).toBe(-1)
    expect(diasHasta("2026-12-09T20:00:00Z", ahora)).toBe(7)
  })

  it("el texto de vencimiento", () => {
    const ahora = new Date("2026-12-02T23:00:00Z")
    expect(textoVencimiento("2026-12-03T04:59:00Z", ahora)).toBe("Vence hoy")
    expect(textoVencimiento("2026-12-02T20:00:00Z", ahora)).toBe("Venció hoy")
    expect(textoVencimiento("2026-12-03T10:00:00Z", ahora)).toBe("Vence mañana")
    expect(textoVencimiento("2026-12-09T10:00:00Z", ahora)).toBe("Vence en 7 días")
    expect(textoVencimiento("2026-12-01T10:00:00Z", ahora)).toBe("Venció ayer")
    expect(textoVencimiento("2026-11-29T10:00:00Z", ahora)).toBe("Venció hace 3 días")
  })
})

describe("próximas entregas", () => {
  it("lista solo las abiertas, por vencimiento, y respeta el límite", () => {
    const cursos = aMisActividades(como<MisActividadesApi>(misActividades)).cursos
    const base = cursos[0].asignaturas[0].actividades[0]
    const otra = { ...base, id: "x2", titulo: "Antes", fechaVencimiento: { iso: "2026-12-03T10:00:00.000Z", texto: "", local: "" } }
    const cerrada = { ...base, id: "x3", titulo: "Cerrada", disponibilidad: "cerrada" as const }
    const mezcla = [{ ...cursos[0], asignaturas: [{ ...cursos[0].asignaturas[0], actividades: [base, cerrada, otra] }] }]
    expect(proximasEntregas(mezcla).map((p) => p.actividad.id)).toEqual(["x2", base.id])
    expect(proximasEntregas(mezcla, 1)).toHaveLength(1)
    expect(proximasEntregas([])).toEqual([])
  })
})

describe("validación del formulario de actividad", () => {
  const ok: DatosActividad = { titulo: "Ensayo", descripcion: null, instrucciones: null, fechaPublicacion: "2026-12-05T08:00", fechaVencimiento: "2026-12-10T23:59", intentosMaximos: 2, modalidad: "individual", conjuntoId: null }

  it("acepta datos coherentes", () => {
    expect(validarDatosActividad(ok, false)).toBeNull()
    expect(validarDatosActividad({ ...ok, modalidad: "grupal", conjuntoId: "cj1" }, false)).toBeNull()
  })

  it("rechaza lo incorrecto", () => {
    expect(validarDatosActividad({ ...ok, titulo: "   " }, false)).toMatch(/título/)
    expect(validarDatosActividad({ ...ok, titulo: "a".repeat(201) }, false)).toMatch(/200/)
    expect(validarDatosActividad({ ...ok, fechaPublicacion: "" }, false)).toMatch(/fecha/)
    expect(validarDatosActividad({ ...ok, fechaVencimiento: "2026-12-05T08:00" }, false)).toMatch(/posterior/)
    expect(validarDatosActividad({ ...ok, fechaVencimiento: "2026-12-01T08:00" }, false)).toMatch(/posterior/)
    for (const n of [0, 11, 1.5, Number.NaN]) expect(validarDatosActividad({ ...ok, intentosMaximos: n }, false), String(n)).toMatch(/intentos/i)
    expect(validarDatosActividad({ ...ok, modalidad: "grupal" }, false)).toMatch(/conjunto/)
    expect(validarDatosActividad({ ...ok, conjuntoId: "cj1" }, false)).toMatch(/individual/)
    expect(validarDatosActividad({ ...ok, modalidad: "grupal", conjuntoId: "../x" }, false)).toMatch(/conjunto/)
    expect(validarDatosActividad({ ...ok, descripcion: "a".repeat(2001) }, false)).toMatch(/2000/)
    expect(validarDatosActividad({ ...ok, instrucciones: "a".repeat(10_001) }, false)).toMatch(/instrucciones/i)
    expect(validarDatosActividad(null, false)).toMatch(/válidos/)
    expect(validarDatosActividad({ ...ok, titulo: 5 }, false)).toMatch(/título/)
  })

  it("exige motivo tras publicar", () => {
    expect(validarDatosActividad(ok, true)).toMatch(/motivo/)
    expect(validarDatosActividad({ ...ok, motivo: "ab" }, true)).toMatch(/motivo/)
    expect(validarDatosActividad({ ...ok, motivo: "Corrección de redacción" }, true)).toBeNull()
    expect(validarDatosActividad({ ...ok, motivo: "x" }, false)).toMatch(/motivo/)
  })

  it("motivoValido mira el tipo antes de recortar", () => {
    expect(motivoValido("abc")).toBe(true)
    expect(motivoValido("  ab  ")).toBe(false)
    expect(motivoValido("a".repeat(501))).toBe(false)
    for (const x of [undefined, null, 5, {}, ["abc"]]) expect(motivoValido(x)).toBe(false)
  })

  it("los ids tienen el formato de las rutas", () => {
    expect(idValido("cmx5mtwwi000jgpijfg1vmf7n")).toBe(true)
    expect(idValido("69749354-b854-4440-80f1-433c31b5573e")).toBe(true)
    for (const x of ["", "a/b", "..", "a b", "a".repeat(41), "%2e%2e", undefined, 5, null, { toString: () => "ok" }]) expect(idValido(x), String(x)).toBe(false)
  })
})

describe("archivos de la entrega (D-137)", () => {
  const f = (name: string, size = 100) => ({ name, size })

  it("acepta PDF, Word, Excel, PowerPoint, JPG y PNG, sin ZIP", () => {
    for (const n of ["a.pdf", "a.DOC", "a.docx", "a.xls", "a.xlsx", "a.ppt", "a.pptx", "a.jpg", "a.jpeg", "a.png"]) expect(extensionPermitida(n), n).toBe(true)
    for (const n of ["a.zip", "a.exe", "a.svg", "a", ".pdf", "a.pdf.exe", "a.txt"]) expect(extensionPermitida(n), n).toBe(false)
    expect(ACCEPT_ENTREGA).toContain(".pptx")
    expect(ACCEPT_ENTREGA).not.toContain("zip")
  })

  it("de 1 a 5 archivos, no vacíos y de hasta 20 MB", () => {
    expect(validarArchivosEntrega([])).toMatch(/al menos un archivo/)
    expect(validarArchivosEntrega([f("a.pdf")])).toBeNull()
    expect(validarArchivosEntrega(Array.from({ length: 5 }, (_, i) => f(`a${i}.pdf`)))).toBeNull()
    expect(validarArchivosEntrega(Array.from({ length: 6 }, (_, i) => f(`a${i}.pdf`)))).toMatch(/hasta 5/)
    expect(validarArchivosEntrega([f("a.zip")])).toMatch(/formato/)
    expect(validarArchivosEntrega([f("a.pdf", 0)])).toMatch(/vacío/)
    expect(validarArchivosEntrega([f("a.pdf", 20 * 1024 * 1024)])).toBeNull()
    expect(validarArchivosEntrega([f("a.pdf", 20 * 1024 * 1024 + 1)])).toMatch(/20 MB/)
    expect(problemaDeArchivo(f("a.pdf"))).toBeNull()
  })

  it("tamaños legibles", () => {
    expect(tamanoLegible(45)).toBe("45 B")
    expect(tamanoLegible(2048)).toMatch(/^2 KB$/)
    expect(tamanoLegible(5 * 1024 * 1024)).toMatch(/^5 MB$/)
  })

  it("los enlaces de descarga codifican los ids", () => {
    expect(urlDescargaAdjunto("a1", "f1")).toBe("/descargas/actividades/a1/adjuntos/f1")
    expect(urlDescargaIntento("i1", "f1")).toBe("/descargas/intentos/i1/f1")
    expect(urlDescargaAdjunto("a/../b", "f")).toBe("/descargas/actividades/a%2F..%2Fb/adjuntos/f")
  })
})

// Códigos del contrato de la API (apps/backend/src/actividades): cada uno debe tener un mensaje propio.
const CODIGOS_400 = ["fecha-invalida", "fechas-incoherentes", "titulo-vacio", "conjunto-requerido", "conjunto-no-admitido", "conjunto-invalido", "motivo-obligatorio", "vencimiento-pasado", "archivos-requeridos", "demasiados-archivos", "archivo-vacio", "formato-no-permitido", "tipo-incoherente", "firma-incoherente", "archivo-malicioso"]
const CODIGOS_409 = ["actividades-solo-lectura", "conjunto-archivado", "fechas-no-editables", "modalidad-no-editable", "intentos-no-reducibles", "ya-publicada", "no-publicada", "ya-visible", "solo-borrador", "actividad-con-historial", "vencimiento-pasado", "demasiados-adjuntos", "actividad-cerrada", "entregas-solo-lectura", "curso-no-iniciado", "sin-grupo", "intentos-cambiaron", "intentos-agotados", "matricula-no-vigente", "asignatura-con-actividades"]

describe("mensajes de error", () => {
  it("todos los códigos del contrato tienen un mensaje en español, distinto del genérico", () => {
    for (const codigo of [...CODIGOS_400, ...CODIGOS_409, "archivo-grande", "no-encontrado"]) {
      expect(CODIGOS_CONOCIDOS, codigo).toContain(codigo)
      const m = mensajeErrorActividad(codigo, "MENSAJE-DEL-BACKEND")
      expect(m, codigo).not.toBe("MENSAJE-DEL-BACKEND")
      expect(m.length, codigo).toBeGreaterThan(10)
      expect(m, codigo).not.toMatch(/\b(undefined|null)\b/)
    }
  })

  it("un código desconocido usa el mensaje del backend", () => {
    expect(mensajeErrorActividad("otro-error", "Texto del servidor")).toBe("Texto del servidor")
  })

  it("«intentos-cambiaron» es neutro, sirve para actividades individuales y remite a «Tus intentos»", () => {
    expect(mensajeErrorActividad("intentos-cambiaron", "")).toMatch(/otro integrante acaba de entregar/)
    expect(mensajeErrorActividad("intentos-cambiaron", "")).toMatch(/Tus intentos/)
    expect(mensajeErrorActividad("tiempo-agotado", "")).toMatch(/Tus intentos/)
    for (const c of CODIGOS_CONOCIDOS) expect(mensajeErrorActividad(c, ""), c).not.toMatch(/\b(bienvenid[oa]|estimad[oa]|el estudiante|la estudiante)\b/i)
  })

  it("el motivo sin entrega se traduce y no hay texto para los que pueden entregar", () => {
    for (const m of ["programada", "cerrada", "curso-no-iniciado", "curso-solo-lectura", "intentos-agotados", "sin-grupo"] as const) expect(textoMotivoSinEntrega(m), m).toBeTruthy()
    expect(textoMotivoSinEntrega(null)).toBeNull()
    expect(textoMotivoSinEntrega("sin-grupo")).toMatch(/grupo/)
  })

  it("etiquetas del historial y del registro", () => {
    expect(etiquetaCampo("fechaVencimiento")).toBe("Fecha de vencimiento")
    expect(etiquetaCampo("conjuntoId")).toBe("Conjunto de grupos")
    expect(etiquetaCampo("nuevo")).toBe("nuevo")
    expect(etiquetaRegistro("publicacion_retirada")).toBe("Publicación retirada")
    expect(etiquetaRegistro("abierta")).toBe("Abierta")
  })
})

describe("respuesta de una subida", () => {
  it("éxito: devuelve el cuerpo", () => {
    const r = interpretarRespuestaSubida<{ intento: { numero: number } }>(201, { intento: { numero: 2 } })
    expect(r).toEqual({ ok: true, datos: { intento: { numero: 2 } } })
  })

  it("error del backend: traduce el código", () => {
    const r = interpretarRespuestaSubida(409, { error: "intentos-cambiaron", mensaje: "otro" })
    expect(r).toMatchObject({ ok: false, estado: 409, error: "intentos-cambiaron" })
    expect(r.ok ? "" : r.mensaje).toMatch(/otro integrante/)
    expect(interpretarRespuestaSubida(413, { error: "archivo-grande", mensaje: "x" })).toMatchObject({ ok: false, estado: 413 })
  })

  it("más de cinco archivos: el mensaje en inglés de multer se traduce", () => {
    const r = interpretarRespuestaSubida(400, { message: "Too many files", error: "Bad Request", statusCode: 400 })
    expect(r.ok ? "" : r.mensaje).toMatch(/hasta 5 archivos/)
    const u = interpretarRespuestaSubida(400, { message: "Unexpected field", error: "Bad Request", statusCode: 400 })
    expect(u.ok ? "" : u.mensaje).toMatch(/hasta 5 archivos/)
  })

  it("un archivo de más de 20 MB: el «File too large» de multer se traduce", () => {
    const r = interpretarRespuestaSubida(413, { message: "File too large", error: "Payload Too Large", statusCode: 413 })
    expect(r.ok ? "" : r.mensaje).toMatch(/supera 20 MB/)
  })

  it("errores de validación del backend: usa el primer mensaje; sin cuerpo, uno genérico", () => {
    const v = interpretarRespuestaSubida(400, { message: ["Los intentos deben ser un entero."], error: "Bad Request" })
    expect(v.ok ? "" : v.mensaje).toBe("Los intentos deben ser un entero.")
    const g = interpretarRespuestaSubida(500, null)
    expect(g.ok ? "" : g.mensaje).toMatch(/Inténtalo de nuevo/)
    expect(interpretarRespuestaSubida(200, null).ok).toBe(false)
  })
})

describe("tamaño máximo configurable y subida de postulaciones", () => {
  it("lee el tamaño de la configuración: entero de 1 a 100, si no, 20", async () => {
    const { leerTamanoMaximoMb } = await import("@/lib/config/archivos")
    expect(leerTamanoMaximoMb("35")).toBe(35)
    for (const x of [undefined, "", "0", "101", "1.5", "abc", "-3"]) expect(leerTamanoMaximoMb(x), String(x)).toBe(20)
  })

  it("interpreta la respuesta de la subida de un documento con los mensajes de siempre", async () => {
    const { interpretarSubidaPostulacion } = await import("@/lib/postulaciones/subida-cliente")
    expect(interpretarSubidaPostulacion(201, { postulacion: { id: "p1" } })).toMatchObject({ ok: true })
    expect(interpretarSubidaPostulacion(413, { message: "File too large" })).toEqual({ ok: false, mensaje: "El archivo supera 20 MB." })
    expect(interpretarSubidaPostulacion(409, { error: "x", mensaje: "No admite documentos." })).toEqual({ ok: false, mensaje: "No admite documentos." })
    expect(interpretarSubidaPostulacion(400, { message: ["Falta el archivo."] })).toEqual({ ok: false, mensaje: "Falta el archivo." })
    expect(interpretarSubidaPostulacion(500, null)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/Inténtalo/) })
  })
})
