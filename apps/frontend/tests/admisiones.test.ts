import { describe, expect, it } from "vitest"
import {
  etiquetaEstadoOferta,
  fechaCortaLegible,
  fechaDiaLegible,
  fechaHoraLegible,
  hoyEcuador,
  mensajeErrorAdmision,
  motivoObligatorio,
  primeraSinOferta,
  requiereMotivoSalto,
  resultadosPermitidos,
  type EntradaListaEspera,
} from "@/lib/admisiones/tipos"
import { buscarRuta } from "@/lib/modules"

const persona = { nombres: "Ana", apellidos: "Mora", correo: "ana@demo.example", identificacion: "9900000001" }
const entrada = (posicion: number, ofertaPendienteId: string | null = null): EntradaListaEspera => ({
  posicion,
  postulacionId: `p${posicion}`,
  validadaEn: "2026-11-01T15:00:00.000Z",
  postulante: persona,
  ofertaPendienteId,
})

describe("ruta /admisiones", () => {
  it("está registrada como implementada para administrador y coordinador, sin pendientes obsoletos", () => {
    const r = buscarRuta("/admisiones")
    expect(r?.estado).toBe("implementada")
    expect(r?.roles).toEqual(["admin", "coordinador"])
    expect(r?.pendientes).toBeUndefined()
  })
})

describe("mensajes de error de admisiones", () => {
  const codigos = [
    "sin-cupos",
    "motivo-salto-obligatorio",
    "requiere-oferta",
    "oferta-vencida",
    "oferta-no-pendiente",
    "cupos-ocupados",
    "no-en-lista",
    "oferta-pendiente",
    "sin-cambio",
    "no-validada",
    "solo-administrador",
  ]
  it("cada código conocido tiene un mensaje propio en español", () => {
    for (const c of codigos) {
      const m = mensajeErrorAdmision(c, "mensaje del backend")
      expect(m, c).not.toBe("mensaje del backend")
      expect(m.length, c).toBeGreaterThan(10)
    }
  })
  it("usa el mensaje del backend para códigos desconocidos y para el estado concreto de la convocatoria", () => {
    expect(mensajeErrorAdmision("otro", "Algo pasó")).toBe("Algo pasó")
    expect(mensajeErrorAdmision("convocatoria-no-admite", "Con la convocatoria en Cerrada ya no se puede.")).toContain("Cerrada")
    expect(mensajeErrorAdmision("convocatoria-no-admite", "")).toContain("convocatoria")
  })
})

describe("decisiones permitidas en la interfaz", () => {
  it("desde Validada se puede admitir, poner en lista o no admitir", () => {
    expect(resultadosPermitidos("validada", false)).toEqual(["admitida", "lista_espera", "no_admitida"])
  })
  it("desde la lista de espera solo se baja a No admitida y nunca a Admitida (D-055, D-057)", () => {
    expect(resultadosPermitidos("lista_espera", false)).toEqual(["no_admitida"])
    expect(resultadosPermitidos("lista_espera", true)).not.toContain("admitida")
  })
  it("cambiar una decisión ya tomada es solo del administrador (D-056)", () => {
    expect(resultadosPermitidos("admitida", false)).toEqual([])
    expect(resultadosPermitidos("admitida", true)).toEqual(["lista_espera", "no_admitida"])
  })
  it("el motivo es obligatorio al no admitir y al cambiar una decisión", () => {
    expect(motivoObligatorio("validada", "admitida")).toBe(false)
    expect(motivoObligatorio("validada", "lista_espera")).toBe(false)
    expect(motivoObligatorio("validada", "no_admitida")).toBe(true)
    expect(motivoObligatorio("admitida", "lista_espera")).toBe(true)
  })
})

describe("salto de la lista de espera (D-053)", () => {
  it("el primero sin oferta pendiente no necesita motivo; los demás sí", () => {
    const lista = [entrada(1, "o1"), entrada(2), entrada(3)]
    expect(primeraSinOferta(lista)?.postulacionId).toBe("p2")
    expect(requiereMotivoSalto(lista, "p2")).toBe(false)
    expect(requiereMotivoSalto(lista, "p3")).toBe(true)
  })
  it("sin nadie en la lista no exige motivo", () => {
    expect(requiereMotivoSalto([], "p1")).toBe(false)
  })
})

describe("fechas de admisiones", () => {
  it("muestra DD/MM/AAAA y la hora de Ecuador", () => {
    expect(fechaDiaLegible("2026-12-05")).toBe("05/12/2026")
    expect(fechaHoraLegible("2026-12-05T03:30:00.000Z")).toBe("04/12/2026 22:30")
    expect(fechaCortaLegible("2026-12-05T03:30:00.000Z")).toBe("04/12/2026")
  })
  it("hoy se calcula en America/Guayaquil", () => {
    expect(hoyEcuador(new Date("2026-12-05T03:30:00.000Z"))).toBe("2026-12-04")
  })
  it("las ofertas tienen los cinco estados con etiqueta", () => {
    expect(Object.keys(etiquetaEstadoOferta)).toEqual(["pendiente", "aceptada", "rechazada", "vencida", "anulada"])
  })
})

describe("mananaEcuador (D-063: la fecha límite es posterior a hoy)", () => {
  it("usa el día de Ecuador aunque en UTC ya sea el día siguiente", async () => {
    const { mananaEcuador } = await import("@/lib/admisiones/tipos")
    // 31/12/2026 23:30 en Ecuador = 01/01/2027 04:30 UTC
    expect(mananaEcuador(new Date("2027-01-01T04:30:00Z"))).toBe("2027-01-01")
    expect(mananaEcuador(new Date("2026-02-28T15:00:00Z"))).toBe("2026-03-01")
  })
  it("traduce los códigos nuevos del backend", async () => {
    const { mensajeErrorAdmision } = await import("@/lib/admisiones/tipos")
    expect(mensajeErrorAdmision("fecha-limite-fuera-de-plazo", "x")).toMatch(/inicio del curso/)
    expect(mensajeErrorAdmision("usar-admisiones", "x")).toMatch(/Admisiones/)
  })
})
