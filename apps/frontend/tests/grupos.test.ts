import { describe, expect, it } from "vitest"
import { mensajeErrorCurso } from "@/lib/cursos/tipos"
import { asignaturaTutor, cursoGrupos, indiceTutor, misGrupos } from "./fixtures/grupos-backend"
import {
  aConjunto,
  aGruposDeAsignatura,
  aGruposDeCurso,
  aMisGrupos,
  aReparto,
  estadoInscripcion,
  fechaInicialAbrir,
  fechaInicialEdicion,
  mensajeErrorUnirse,
  minimoFecha,
  fechaDiaLegible,
  fechaInstante,
  mensajeErrorGrupo,
  motivoValido,
  resumenReparto,
  textoCapacidad,
  textoPlazas,
  type ConjuntoApi,
  type GruposDeAsignaturaApi,
  type GruposDeCursoApi,
  type IndiceTutorApi,
  type MisGruposApi,
} from "@/lib/grupos/tipos"

// Formas reales de las respuestas del backend (apps/backend/src/grupos/grupos.service.ts, vistasDeConjuntos y misGrupos).
const conjuntoReal: ConjuntoApi = {
  id: "cj1",
  asignaturaId: "as1",
  nombre: "Grupos del ensayo final",
  descripcion: null,
  modo: "inscripcion",
  inscripcionAbierta: true,
  fechaLimiteInscripcion: "2026-12-20",
  inscripcionVencida: false,
  archivado: false,
  archivadoEn: null,
  grupos: [
    {
      id: "g1",
      nombre: "Grupo 1",
      orden: 1,
      capacidadMaxima: 2,
      capacidadMinima: 2,
      totalIntegrantes: 1,
      plazasLibres: 1,
      porDebajoDelMinimo: true,
      archivado: false,
      archivadoEn: null,
      integrantes: [{ pertenenciaId: "p1", matriculaId: "m1", nombres: "Ana", apellidos: "Pérez", correo: "ana.perez@mail.example", desde: "2026-12-02T15:00:00.000Z", origen: "inscripcion", motivo: null }],
    },
    { id: "g2", nombre: "Grupo 2", orden: 2, capacidadMaxima: 2, capacidadMinima: null, totalIntegrantes: 0, plazasLibres: 2, porDebajoDelMinimo: false, archivado: true, archivadoEn: "2026-12-02T15:00:00.000Z", integrantes: [] },
  ],
  sinGrupo: [{ matriculaId: "m2", nombres: "Luis", apellidos: "Mora", correo: "luis.mora@mail.example" }],
  historial: [
    {
      id: "h1",
      grupoId: "g2",
      grupo: "Grupo 2",
      matriculaId: "m3",
      nombres: "Eva",
      apellidos: "Silva",
      correo: "eva.silva@mail.example",
      desde: "2026-12-01T15:00:00.000Z",
      hasta: "2026-12-02T03:00:00.000Z",
      origen: "tutor",
      causaFin: "movido",
      motivoInicio: null,
      motivoFin: "Pidió trabajar con su equipo",
      registradoPor: "Valeria Tutora",
      finalizadoPor: "Valeria Tutora",
    },
  ],
}
const curso = { id: "c1", nombre: "Curso", estado: "en_curso" as const, estadoEtiqueta: "En curso" }

describe("adaptadores de grupos con la forma real del backend", () => {
  it("conserva GET tutor/asignaturas/:id/conjuntos-grupos", () => {
    const r = aGruposDeAsignatura({ asignatura: { id: "as1", nombre: "Redacción" }, curso, soloLectura: false, conjuntos: [conjuntoReal] })
    expect(r.conjuntos[0].grupos[0].integrantes[0].pertenenciaId).toBe("p1")
    expect(r.conjuntos[0].sinGrupo[0].matriculaId).toBe("m2")
    expect(r.conjuntos[0].historial[0].causaFin).toBe("movido")
    expect(r.asignatura.nombre).toBe("Redacción")
  })

  it("tolera listas ausentes sin romper la página", () => {
    const vacio = aConjunto({ ...conjuntoReal, grupos: undefined, sinGrupo: undefined, historial: undefined } as unknown as ConjuntoApi)
    expect(vacio.grupos).toEqual([])
    expect(vacio.sinGrupo).toEqual([])
    expect(vacio.historial).toEqual([])
    expect(aGruposDeAsignatura({ asignatura: { id: "a", nombre: "A" }, curso, soloLectura: true } as never).conjuntos).toEqual([])
  })

  it("lee POST repartir: asignados, noUbicados y conjunto", () => {
    const r = aReparto({
      asignados: [{ matriculaId: "m2", nombres: "Luis", apellidos: "Mora", correo: "luis.mora@mail.example", grupoId: "g2", grupo: "Grupo 2" }],
      noUbicados: [{ matriculaId: "m4", nombres: "Rosa", apellidos: "Vera", correo: "rosa.vera@mail.example" }],
      conjunto: conjuntoReal,
    })
    expect(r.asignados[0].grupo).toBe("Grupo 2")
    expect(r.noUbicados).toHaveLength(1)
    expect(resumenReparto(r)).toBe("Se asignó a 1 estudiante. 1 estudiante quedó sin grupo por falta de plazas.")
    expect(resumenReparto({ asignados: [], noUbicados: [] })).toBe("No se asignó a nadie.")
    expect(resumenReparto({ asignados: r.asignados.concat(r.asignados), noUbicados: [] })).toBe("Se asignó a 2 estudiantes.")
  })

  it("lee GET cursos/:id/grupos (curso y asignaturas con conjuntos)", () => {
    const r = aGruposDeCurso({ curso, asignaturas: [{ id: "as1", nombre: "Redacción", conjuntos: [conjuntoReal] }] })
    expect(r.asignaturas[0].conjuntos[0].historial[0].motivoFin).toBe("Pidió trabajar con su equipo")
    expect(aGruposDeCurso({ curso } as never).asignaturas).toEqual([])
  })

  it("lee GET mi-curso/grupos: miGrupo con compañeros y grupos disponibles", () => {
    const r = aMisGrupos({
      cursos: [
        {
          ...curso,
          soloLectura: false,
          asignaturas: [
            {
              id: "as1",
              nombre: "Redacción",
              conjuntos: [
                {
                  id: "cj1",
                  nombre: "Ensayo",
                  descripcion: null,
                  modo: "inscripcion",
                  inscripcionAbierta: true,
                  fechaLimiteInscripcion: "2026-12-20",
                  inscripcionVencida: false,
                  puedeUnirse: false,
                  miGrupo: { id: "g1", nombre: "Grupo 1", capacidadMaxima: 3, capacidadMinima: null, totalIntegrantes: 2, companeros: [{ nombres: "Ana", apellidos: "Pérez", correo: "ana.perez@mail.example" }] },
                  gruposDisponibles: [],
                },
                {
                  id: "cj2",
                  nombre: "Debate",
                  descripcion: "Parejas",
                  modo: "inscripcion",
                  inscripcionAbierta: true,
                  fechaLimiteInscripcion: null,
                  inscripcionVencida: false,
                  puedeUnirse: true,
                  miGrupo: null,
                  gruposDisponibles: [{ id: "g9", nombre: "Pareja 1", plazasLibres: 1 }],
                },
              ],
            },
          ],
        },
      ],
    })
    const [con, sin] = r.cursos[0].asignaturas[0].conjuntos
    expect(con.miGrupo?.companeros[0].correo).toBe("ana.perez@mail.example")
    expect(sin.miGrupo).toBeNull()
    expect(sin.gruposDisponibles[0].plazasLibres).toBe(1)
    expect(aMisGrupos({} as never).cursos).toEqual([])
  })
})

describe("textos y fechas de grupos", () => {
  it("fechas en DD/MM/AAAA y zona America/Guayaquil", () => {
    expect(fechaDiaLegible("2026-12-20")).toBe("20/12/2026")
    // 02/12/2026 03:00 UTC = 01/12/2026 22:00 en Guayaquil.
    expect(fechaInstante("2026-12-02T03:00:00.000Z")).toBe("01/12/2026")
    expect(fechaInstante("2026-12-02T15:00:00.000Z")).toBe("02/12/2026")
  })

  it("describe la inscripción con la fecha límite", () => {
    expect(estadoInscripcion(conjuntoReal)).toBe("Inscripción abierta · fecha límite 20/12/2026")
    expect(estadoInscripcion({ ...conjuntoReal, inscripcionVencida: true })).toBe("Inscripción abierta, pero vencida · fecha límite 20/12/2026")
    expect(estadoInscripcion({ ...conjuntoReal, inscripcionAbierta: false, fechaLimiteInscripcion: null })).toBe("Inscripción cerrada")
    expect(estadoInscripcion({ ...conjuntoReal, modo: "manual" })).toMatch(/Sin inscripción/)
  })

  it("capacidad, plazas y motivo", () => {
    expect(textoCapacidad(conjuntoReal.grupos[0])).toBe("1 de 2 · mínimo 2")
    expect(textoCapacidad(conjuntoReal.grupos[1])).toBe("0 de 2")
    expect(textoPlazas(1)).toBe("1 plaza libre")
    expect(textoPlazas(3)).toBe("3 plazas libres")
    expect(motivoValido("  ab ")).toBe(false)
    expect(motivoValido("abc")).toBe(true)
    expect(motivoValido("x".repeat(501))).toBe(false)
  })
})

describe("mensajes de error de grupos", () => {
  const codigos = [
    "grupos-solo-lectura", "grupo-lleno", "ya-en-grupo", "matricula-no-vigente", "mismo-grupo", "pertenencia-cambiada", "inscripcion-cerrada", "inscripcion-vencida",
    "inscripcion-ya-abierta", "inscripcion-ya-cerrada", "conjunto-manual", "nombre-duplicado", "capacidad-menor-que-integrantes", "grupo-con-historial", "conjunto-con-historial",
    "ultimo-grupo", "asignatura-con-grupos", "motivo-obligatorio", "capacidad-invalida", "grupos-requeridos", "grupo-invalido", "fecha-limite-pasada",
    "fecha-limite-solo-inscripcion", "fecha-invalida", "nombre-vacio", "no-encontrado",
    // D-127
    "grupo-con-integrantes", "conjunto-con-integrantes", "ultimo-grupo-activo", "grupo-ya-archivado", "grupo-no-archivado", "conjunto-ya-archivado", "conjunto-no-archivado",
    "grupo-archivado", "conjunto-archivado",
  ]
  it("traduce todos los códigos del contrato", () => {
    for (const codigo of codigos) expect(mensajeErrorGrupo(codigo, "x"), codigo).not.toBe("x")
    expect(mensajeErrorGrupo("otro", "mensaje del servidor")).toBe("mensaje del servidor")
  })

  it("D-127: un grupo archivado se lee con su marca y los adaptadores completan `archivado` si falta", () => {
    expect(conjuntoReal.grupos[1].archivado).toBe(true)
    const sinMarca = aConjunto({ ...conjuntoReal, archivado: undefined, grupos: [{ ...conjuntoReal.grupos[0], archivado: undefined }] } as unknown as ConjuntoApi)
    expect(sinMarca.archivado).toBe(false)
    expect(sinMarca.grupos[0].archivado).toBe(false)
  })

  it("traduce asignatura-con-grupos también al quitar una asignatura", () => {
    expect(mensajeErrorCurso("asignatura-con-grupos", "x")).not.toBe("x")
  })
})

// ------------------------------------------------------------------ JSON real del backend (tests/fixtures/grupos-backend.ts)
const claves = (o: unknown) => Object.keys(o as object).sort()

describe("respuestas reales del backend (sincronizar con tests/fixtures/grupos-backend.ts)", () => {
  const asig = asignaturaTutor as GruposDeAsignaturaApi
  const cursoReal = cursoGrupos as GruposDeCursoApi
  const mis = misGrupos as MisGruposApi
  const indice = indiceTutor as IndiceTutorApi

  it("GET tutor/grupos", () => {
    expect(claves(indice)).toEqual(["cursos"])
    expect(claves(indice.cursos[0])).toEqual(["asignaturas", "estado", "estadoEtiqueta", "id", "nombre", "soloLectura"])
    expect(claves(indice.cursos[0].asignaturas[0])).toEqual(["id", "nombre", "totalConjuntos"])
  })

  it("GET tutor/asignaturas/:id/conjuntos-grupos", () => {
    expect(claves(asig)).toEqual(["asignatura", "conjuntos", "curso", "soloLectura"])
    const c = aGruposDeAsignatura(asig).conjuntos[0]
    expect(claves(c)).toEqual(["archivado", "archivadoEn", "asignaturaId", "descripcion", "fechaLimiteInscripcion", "grupos", "historial", "id", "inscripcionAbierta", "inscripcionVencida", "modo", "nombre", "sinGrupo"])
    expect(claves(c.grupos[0])).toEqual(["archivado", "archivadoEn", "capacidadMaxima", "capacidadMinima", "id", "integrantes", "nombre", "orden", "plazasLibres", "porDebajoDelMinimo", "totalIntegrantes"])
    const i = c.grupos.flatMap((g) => g.integrantes)[0]
    expect(claves(i)).toEqual(["apellidos", "correo", "desde", "matriculaId", "motivo", "nombres", "origen", "pertenenciaId"])
    const h = c.historial[0]
    expect(claves(h)).toEqual(["apellidos", "causaFin", "correo", "desde", "finalizadoPor", "grupo", "grupoId", "hasta", "id", "matriculaId", "motivoFin", "motivoInicio", "nombres", "origen", "registradoPor"])
    expect(typeof h.registradoPor).toBe("string")
    expect(estadoInscripcion(aGruposDeAsignatura(asig).conjuntos[1])).toMatch(/Inscripción/)
  })

  it("GET mi-curso/grupos", () => {
    expect(claves(mis)).toEqual(["cursos"])
    expect(claves(mis.cursos[0])).toEqual(["asignaturas", "estado", "estadoEtiqueta", "id", "nombre", "soloLectura"])
    const conjuntos = aMisGrupos(mis).cursos[0].asignaturas[0].conjuntos
    expect(claves(conjuntos[0])).toEqual(["descripcion", "fechaLimiteInscripcion", "gruposDisponibles", "id", "inscripcionAbierta", "inscripcionVencida", "miGrupo", "modo", "nombre", "puedeUnirse"])
    const mio = conjuntos.find((c) => c.miGrupo)!.miGrupo!
    expect(claves(mio)).toEqual(["capacidadMaxima", "capacidadMinima", "companeros", "id", "nombre", "totalIntegrantes"])
    for (const p of mio.companeros) expect(claves(p)).toEqual(["apellidos", "correo", "nombres"])
  })

  it("GET cursos/:id/grupos", () => {
    expect(claves(cursoReal)).toEqual(["asignaturas", "curso"])
    expect(claves(cursoReal.curso)).toEqual(["estado", "estadoEtiqueta", "id", "nombre"])
    const a = aGruposDeCurso(cursoReal).asignaturas[0]
    expect(claves(a)).toEqual(["conjuntos", "id", "nombre"])
    expect(a.conjuntos[0].historial.length + a.conjuntos[0].grupos.length).toBeGreaterThan(0)
  })

  it("POST repartir: forma del servicio (asignados, noUbicados y el conjunto real)", () => {
    // El reparto modifica datos, así que no se pidió al backend: las claves de asignados/noUbicados salen de repartirFaltantes.
    const r = aReparto({ asignados: [], noUbicados: [], conjunto: aGruposDeAsignatura(asig).conjuntos[0] })
    expect(claves(r)).toEqual(["asignados", "conjunto", "noUbicados"])
    expect(claves(r.conjunto)).toEqual(claves(aGruposDeAsignatura(asig).conjuntos[0]))
  })
})

describe("fecha límite vencida al editar un conjunto", () => {
  const vencido = { fechaLimiteInscripcion: "2026-11-01", inscripcionVencida: true }
  it("al editar conserva la fecha original aunque haya vencido; al abrir la inscripción arranca vacía", () => {
    expect(fechaInicialEdicion(vencido)).toBe("2026-11-01")
    expect(fechaInicialEdicion({ fechaLimiteInscripcion: null })).toBe("")
    expect(fechaInicialAbrir(vencido)).toBe("")
    expect(fechaInicialAbrir({ fechaLimiteInscripcion: "2026-12-30", inscripcionVencida: false })).toBe("2026-12-30")
  })
  it("sin `min` cuando el valor es el original; con `min` si se cambia", () => {
    expect(minimoFecha("2026-11-01", "2026-11-01", "2026-12-02")).toBeUndefined()
    expect(minimoFecha("2026-12-10", "2026-11-01", "2026-12-02")).toBe("2026-12-02")
    expect(minimoFecha("", undefined, "2026-12-02")).toBe("2026-12-02")
  })
})

describe("mensajes del estudiante al unirse", () => {
  it("están en segunda persona", () => {
    expect(mensajeErrorUnirse("ya-en-grupo", "x")).toBe("Ya estás en un grupo de este conjunto; solo tu tutor puede cambiarte.")
    for (const c of ["grupo-lleno", "inscripcion-cerrada", "inscripcion-vencida", "matricula-no-vigente", "grupos-solo-lectura"]) expect(mensajeErrorUnirse(c, "x"), c).not.toBe("x")
    expect(mensajeErrorUnirse("otro", "del servidor")).toBe("del servidor")
  })
})
