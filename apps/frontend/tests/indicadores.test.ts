import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { ChipsIndicadores, NotasProvisionales, SeccionIndicadores } from "@/components/seguimiento/indicadores"
import { construirNavegacion } from "@/lib/navigation"
import { usuarios } from "@/lib/mock-data"
import {
  aDetalleSeguimiento,
  aIndicadores,
  aListaSeguimiento,
  aMiSeguimiento,
  aNotasProvisionales,
  aResumenGestion,
  aResumenIndicadores,
  aRiesgo,
  textoRiesgo,
  enlacesEstudiante,
  enlacesGestion,
  enlacesTutor,
  etiquetasIndicadores,
  tieneAlertas,
} from "@/lib/seguimiento/tipos"

const leer = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8")
const fecha = { iso: "2026-12-05T15:30:00.000Z", texto: "05/12/2026 10:30", local: "2026-12-05T10:30" }
const asignatura = { id: "as1", nombre: "Metodología" }
const completos = {
  calculadoEn: fecha,
  actividadesVencidas: { cantidad: 1, items: [{ id: "a1", titulo: "Ensayo", asignatura, plazo: fecha }] },
  evaluacionesSinRendir: { cantidad: 1, items: [{ id: "e1", titulo: "Prueba 1", asignatura, cierre: fecha, motivo: "no-rendida" }] },
  calificacionesBajoMinimo: { cantidad: 1, provisionales: 1, items: [{ tipo: "evaluacion", id: "e2", titulo: "Prueba 2", asignatura, nota: "55.00", notaMinima: "70.00", provisional: true }] },
  progreso: { actividades: { total: 4, entregadas: 2, vencidas: 1, pendientes: 1 }, evaluaciones: { total: 2, rendidas: 1, sinRendir: 1, pendientes: 0 }, calificaciones: { ponderados: 3, calificados: 1 } },
  asignaturasNoAprobadas: { cantidad: 1, items: [{ asignatura, notaFinal: "60.00", notaMinima: "70.00", cierreNumero: 1, publicadoEn: fecha }] },
  fechasLimitePendientes: { cantidad: 1, items: [{ tipo: "actividad", id: "a2", titulo: "Informe", asignatura, fechaLimite: fecha }] },
  compromisosVencidos: { cantidad: 1, items: [{ id: "c1", descripcion: "Enviar borrador", fechaLimite: { fecha: "2026-12-01", texto: "01/12/2026" } }] },
}

describe("adaptadores de indicadores (§13.2)", () => {
  it("aceptan nulos, basura y listas sin forma sin lanzar", () => {
    for (const x of [null, undefined, 5, "x", [], {}]) {
      expect(() => aIndicadores(x)).not.toThrow()
      expect(() => aResumenIndicadores(x)).not.toThrow()
      expect(() => aNotasProvisionales(x)).not.toThrow()
      expect(() => aResumenGestion(x)).not.toThrow()
    }
    expect(aIndicadores(null)).toBeNull()
    expect(aResumenIndicadores("x")).toBeNull()
    expect(aResumenGestion(undefined)).toBeNull()
    const vacio = aIndicadores({})!
    expect(vacio.actividadesVencidas).toEqual({ cantidad: 0, items: [] })
    expect(vacio.progreso.actividades.total).toBe(0)
    expect(vacio.calculadoEn).toBeNull()
  })
  it("descartan elementos sin id y recalculan la cantidad", () => {
    const i = aIndicadores({ ...completos, actividadesVencidas: { cantidad: 9, items: [{ titulo: "sin id" }, null, { id: "a1", titulo: "Ok", asignatura: null, plazo: null }] } })!
    expect(i.actividadesVencidas.cantidad).toBe(1)
    expect(i.actividadesVencidas.items[0]).toMatchObject({ id: "a1", plazo: null, asignatura: { id: "", nombre: "Asignatura" } })
  })
  it("el resumen de lista conserva los conteos y las listas aceptan indicadores ausentes", () => {
    const r = aResumenIndicadores({ actividadesVencidas: 2, evaluacionesSinRendir: -1, calificacionesBajoMinimo: 3, calificacionesBajoMinimoProvisionales: 1, asignaturasNoAprobadas: "x", fechasLimitePendientes: 4, compromisosVencidos: 1, progreso: null })!
    expect(r).toMatchObject({ actividadesVencidas: 2, evaluacionesSinRendir: 0, calificacionesBajoMinimo: 3, asignaturasNoAprobadas: 0, compromisosVencidos: 1 })
    const filas = aListaSeguimiento({ estudiantes: [{ matriculaId: "m1", conteos: { compromisosVencidos: 2 } }, { matriculaId: "m2", indicadores: { actividadesVencidas: 1 } }] })
    expect(filas[0].indicadores).toBeNull()
    expect(tieneAlertas(filas[0].indicadores, filas[0].conteos)).toBe(true)
    expect(filas[1].indicadores?.actividadesVencidas).toBe(1)
  })
  it("el detalle y «Mi seguimiento» traen indicadores y, solo si llegan, notas provisionales", () => {
    const base = { matricula: { id: "m1" }, registros: [], compromisos: [], indicadores: completos }
    expect(aDetalleSeguimiento(base)!.notasProvisionales).toBeNull()
    const conNotas = aDetalleSeguimiento({ ...base, notasProvisionales: [{ asignatura, planCompleto: true, notaProvisional: "81.50", motivoSinNota: null, notaMinima: 70, aprobado: true }, { asignatura: { id: "as2", nombre: "Estadística" }, planCompleto: false, notaProvisional: null, motivoSinNota: "plan-incompleto", notaMinima: 70, aprobado: null }, { sin: "asignatura" }] })!
    expect(conNotas.notasProvisionales).toHaveLength(2)
    expect(conNotas.notasProvisionales![1]).toMatchObject({ notaProvisional: null, motivoSinNota: "plan-incompleto", aprobado: null })
    expect(aMiSeguimiento({ cursos: [{ matriculaId: "m1" }] })[0].indicadores).toBeNull()
    expect(aMiSeguimiento({ cursos: [{ matriculaId: "m1", indicadores: completos }] })[0].indicadores?.compromisosVencidos.cantidad).toBe(1)
  })
  it("el resumen de gestión se adapta con enteros seguros", () => {
    const r = aResumenGestion({ calculadoEn: fecha, matriculasVigentes: 12, postulacionesEnProceso: "7", entregasPorRevisar: 3, compromisosVencidos: null, estudiantesConCalificacionBajoMinimo: 2 })!
    expect(r).toMatchObject({ matriculasVigentes: 12, postulacionesEnProceso: 0, entregasPorRevisar: 3, compromisosVencidos: 0 })
    // D-306: el backend retiró «estudiantesConCalificacionBajoMinimo»; aunque llegue, el adaptador no lo conserva.
    expect(r).not.toHaveProperty("estudiantesConCalificacionBajoMinimo")
    expect(r.calculadoEn?.texto).toBe("05/12/2026 10:30")
  })
})

describe("riesgo informado por el backend (§13.3)", () => {
  it("solo se acepta el estado pendiente; un nivel nunca se conserva y el texto es el institucional", () => {
    expect(aRiesgo({ estado: "pendiente-definicion-institucional", nivel: null })).toEqual({ estado: "pendiente-definicion-institucional", nivel: null })
    expect(aRiesgo({ estado: "calculado", nivel: "alto" })?.nivel).toBeNull()
    expect(aRiesgo(null)).toBeNull()
    for (const r of [aRiesgo({ estado: "pendiente-definicion-institucional", nivel: null }), aRiesgo({ estado: "otro", nivel: "alto" }), null]) expect(textoRiesgo(r)).toBe("Pendiente de definición institucional")
    expect(aListaSeguimiento({ estudiantes: [{ matriculaId: "m1", riesgo: { estado: "pendiente-definicion-institucional", nivel: null } }] })[0].riesgo?.nivel).toBeNull()
    expect(aDetalleSeguimiento({ matricula: { id: "m1" } })!.riesgo).toBeNull()
  })
})

describe("presentación de indicadores", () => {
  const todo = aIndicadores(completos)!
  it("el coordinador no ve notas provisionales: sin la lista no se dibuja la sección (P4)", () => {
    expect(renderToStaticMarkup(createElement(NotasProvisionales, { notas: null }))).toBe("")
    const con = renderToStaticMarkup(createElement(NotasProvisionales, { notas: aNotasProvisionales([{ asignatura, planCompleto: true, notaProvisional: "81.50", motivoSinNota: null, notaMinima: 70, aprobado: true }]) }))
    expect(con).toContain("Notas provisionales por asignatura")
    expect(con).toContain("Provisional: no es la nota final publicada")
  })
  it("las etiquetas dicen la cantidad, marcan las provisionales y no hablan de riesgo", () => {
    const e = etiquetasIndicadores(aResumenIndicadores({ actividadesVencidas: 1, evaluacionesSinRendir: 2, calificacionesBajoMinimo: 2, calificacionesBajoMinimoProvisionales: 1, asignaturasNoAprobadas: 1, compromisosVencidos: 3 })!)
    expect(e).toEqual(["1 actividad vencida", "2 evaluaciones sin rendir", "2 calificaciones bajo el mínimo (1 provisional)", "1 asignatura no aprobada", "3 compromisos vencidos"])
    expect(e.join(" ")).not.toMatch(/riesgo|alto|medio|bajo riesgo/i)
    expect(etiquetasIndicadores(aResumenIndicadores({})!)).toEqual([])
  })
  it("la lista dice «Sin alertas» o «no disponibles» en vez de inventar ceros", () => {
    expect(renderToStaticMarkup(createElement(ChipsIndicadores, { indicadores: null }))).toContain("Indicadores no disponibles")
    expect(renderToStaticMarkup(createElement(ChipsIndicadores, { indicadores: aResumenIndicadores({})! }))).toContain("Sin alertas")
  })
  it("la sección muestra hechos, fechas DD/MM/AAAA, enlaces por rol y ningún nivel de riesgo", () => {
    const tutor = renderToStaticMarkup(createElement(SeccionIndicadores, { indicadores: todo, enlaces: enlacesTutor }))
    expect(tutor).toContain("Calculado el 05/12/2026 10:30")
    expect(tutor).toContain('href="/tutor/actividades/as1/a1"')
    expect(tutor).toContain('href="/tutor/evaluaciones/as1/e1"')
    expect(tutor).toContain("Provisional")
    expect(tutor).toContain("2 de 4")
    expect(tutor).not.toMatch(/nivel (alto|medio|bajo)|riesgo (alto|medio|bajo)/i)
    const gestion = renderToStaticMarkup(createElement(SeccionIndicadores, { indicadores: todo, enlaces: enlacesGestion("cu1") }))
    expect(gestion).toContain('href="/cursos/cu1/actividades/a1"')
    const propio = renderToStaticMarkup(createElement(SeccionIndicadores, { indicadores: todo, enlaces: enlacesEstudiante, propio: true }))
    expect(propio).toContain('href="/estudiante/actividades/a1"')
    expect(propio).toContain("Solo cuentan calificaciones ya publicadas")
    expect(propio).not.toMatch(/riesgo/i)
  })
})

describe("sin datos de ejemplo en seguimiento, panel, navegación y búsqueda", () => {
  it("/dashboard usa el resumen real y no importa mock-data ni los gráficos de ejemplo", () => {
    const c = leer("app/(app)/dashboard/page.tsx")
    expect(c).toContain("resumenSeguimientoGestion")
    expect(c).toContain("prepararPagina")
    expect(c).toContain("Indicadores institucionales pendientes de definición")
    expect(c).toContain("TEXTO_RIESGO_PENDIENTE")
    expect(c).not.toMatch(/mock-data|RetentionChart|RiskByProgramChart|AtRiskCard|RiskRulesCard|AlertsCard/)
  })
  it("la navegación y la búsqueda global no importan mock-data", () => {
    for (const f of ["lib/navigation.ts", "components/app-shell/global-search.tsx"]) expect(leer(f), f).not.toMatch(/mock-data/)
    expect(leer("components/app-shell/global-search.tsx")).toContain("construirNavegacion")
  })
  it("el menú ya no calcula insignias con datos de ejemplo", () => {
    for (const cuenta of usuarios) for (const rol of cuenta.roles) for (const s of construirNavegacion(rol, cuenta)) for (const i of s.items) expect(i.badge, `${cuenta.nombre} ${i.href}`).toBeUndefined()
  })
  it("las pantallas de seguimiento no calculan ni muestran riesgo", () => {
    for (const f of ["components/seguimiento/indicadores.tsx", "components/seguimiento/tutor-estudiantes.tsx", "components/seguimiento/tutor-detalle.tsx", "components/seguimiento/mi-seguimiento.tsx", "components/estudiantes/estudiantes-table.tsx", "components/estudiantes/estudiante-sheet.tsx"]) {
      expect(leer(f), f).not.toMatch(/mock-data|RiskBadge|RiskDot|nivelRiesgo|motivosRiesgo/)
    }
  })
  it("los componentes de riesgo y contacto de ejemplo ya no existen", () => {
    for (const f of ["components/status/risk-badge.tsx", "components/tutoria/contact-form.tsx", "components/tutoria/contact-timeline.tsx", "components/dashboard/at-risk-card.tsx"]) {
      expect(() => leer(f), f).toThrow()
    }
  })
})
