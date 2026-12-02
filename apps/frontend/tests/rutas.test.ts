import { existsSync, readdirSync, statSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { describe, expect, it } from "vitest"
import { destinoSeguro, puedeAcceder } from "@/lib/access"
import { RUTAS, buscarRuta, esRutaPublica } from "@/lib/modules"

const raiz = process.cwd()
const grupos = ["(app)", "(auth)", "(public)"]

function paginaPropia(ruta: string) {
  return grupos.some((g) => existsSync(join(raiz, "app", g, ...ruta.split("/").filter(Boolean), "page.tsx")))
}

function listarPaginas(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const completo = join(dir, nombre)
    if (statSync(completo).isDirectory()) return listarPaginas(completo)
    return nombre === "page.tsx" ? [completo] : []
  })
}

describe("registro de rutas", () => {
  it("no repite ids ni rutas", () => {
    expect(new Set(RUTAS.map((r) => r.id)).size).toBe(RUTAS.length)
    expect(new Set(RUTAS.map((r) => r.ruta)).size).toBe(RUTAS.length)
  })

  it("toda ruta privada tiene roles y toda ruta pública no los necesita", () => {
    for (const r of RUTAS) {
      if (r.publica) expect(r.roles, r.ruta).toEqual([])
      else expect(r.roles.length, r.ruta).toBeGreaterThan(0)
    }
  })

  it("'requiere' solo se usa en rutas del rol Postulante/Estudiante", () => {
    for (const r of RUTAS.filter((x) => x.requiere)) expect(r.roles.includes("postulante"), r.ruta).toBe(true)
  })

  it("las rutas implementadas tienen su propia página", () => {
    for (const r of RUTAS.filter((x) => x.estado === "implementada")) expect(paginaPropia(r.ruta), r.ruta).toBe(true)
  })

  it("las rutas provisionales privadas se resuelven con la pantalla comodín y no tienen página propia", () => {
    expect(existsSync(join(raiz, "app", "(app)", "[...ruta]", "page.tsx"))).toBe(true)
    for (const r of RUTAS.filter((x) => x.estado === "provisional" && !x.publica)) {
      expect(paginaPropia(r.ruta), r.ruta).toBe(false)
    }
  })

  it("las rutas provisionales públicas tienen su página", () => {
    for (const r of RUTAS.filter((x) => x.estado === "provisional" && x.publica)) expect(paginaPropia(r.ruta), r.ruta).toBe(true)
  })

  it("ninguna página existente queda fuera del registro (el proxy no la protegería)", () => {
    const sinRegistrar: string[] = []
    for (const g of grupos) {
      const base = join(raiz, "app", g)
      for (const archivo of listarPaginas(base)) {
        const segmentos = relative(base, archivo).split(sep).slice(0, -1)
        if (segmentos.some((s) => s.startsWith("["))) continue
        const ruta = "/" + segmentos.join("/")
        if (!buscarRuta(ruta)) sinRegistrar.push(ruta)
      }
    }
    expect(sinRegistrar).toEqual([])
  })

  it("las pantallas provisionales describen qué incluirán", () => {
    for (const r of RUTAS.filter((x) => x.estado === "provisional")) expect(r.incluira?.length ?? 0, r.ruta).toBeGreaterThan(0)
  })
})

describe("verificación pública del comprobante", () => {
  it("/verificar/<código> es pública por prefijo, con o sin barra final", () => {
    expect(esRutaPublica("/verificar/ABCD-EFGH-JKMN-PQRS")).toBe(true)
    expect(esRutaPublica("/verificar/abcdefghjkmnpqrs/")).toBe(true)
    expect(esRutaPublica("/verificar/ABCD?x=1")).toBe(true)
  })

  it("/verificar (formulario) es pública y se registra", () => {
    expect(esRutaPublica("/verificar")).toBe(true)
    expect(buscarRuta("/verificar")?.publica).toBe(true)
    expect(paginaPropia("/verificar")).toBe(true)
    expect(existsSync(join(raiz, "app", "(public)", "verificar", "[codigo]", "page.tsx"))).toBe(true)
  })

  it("el prefijo no es un comodín", () => {
    for (const ruta of ["/verificarX", "/verificar-x", "/verificar/", "/verificar/A/B", "/verificar/A/../login", "/verificar/..", "/verificar/%2e%2e", "/verificar//evil.example", "/verificar/A B", "/otra/verificar/ABCD"]) {
      expect(esRutaPublica(ruta), ruta).toBe(ruta === "/verificar/")
    }
    expect(esRutaPublica("/verificar/" + "A".repeat(65))).toBe(false)
    // Las rutas privadas siguen sin sesión fuera del registro.
    expect(esRutaPublica("/matriculas")).toBe(false)
    expect(esRutaPublica("/descargas/matriculas/x")).toBe(false)
  })

  it("destinoSeguro no abre redirecciones a través del prefijo", () => {
    expect(destinoSeguro("/verificar/ABCD-EFGH", "admin")).toBe("/verificar/ABCD-EFGH")
    expect(destinoSeguro("//evil.example/verificar/ABCD", "admin")).toBeNull()
    expect(destinoSeguro("/verificar//evil.example", "admin")).toBeNull()
    expect(destinoSeguro("/verificar/..//evil.example", "admin")).toBeNull()
    expect(destinoSeguro("/verificar/A/../../login", "admin")).toBeNull()
    expect(destinoSeguro("/verificarX", "admin")).toBeNull()
  })

  it("/matriculas está implementada, es de gestión y no menciona decisiones pendientes", () => {
    const m = buscarRuta("/matriculas")
    expect(m?.estado).toBe("implementada")
    expect(m?.roles).toEqual(["admin", "coordinador"])
    expect(m?.pendientes).toBeUndefined()
  })
})

describe("ruta con parámetro /cursos/<id>", () => {
  it("se registra solo para gestión y con su propia página", () => {
    const r = buscarRuta("/cursos/cm1abcdefghij0123456789")
    expect(r?.roles).toEqual(["admin", "coordinador"])
    expect(r?.ruta).toBe("/cursos/cm1abcdefghij0123456789")
    expect(buscarRuta("/cursos/cm1abc/")?.id).toBe("cursos-detalle")
    expect(existsSync(join(raiz, "app", "(app)", "cursos", "[id]", "page.tsx"))).toBe(true)
  })

  it("no es un comodín ni es pública", () => {
    for (const ruta of ["/cursos/", "/cursos/a/b", "/cursos/..", "/cursos/%2e%2e", "/cursos//evil.example", "/cursos/A B", "/cursosX/abc", "/otra/cursos/abc"]) {
      expect(buscarRuta(ruta)?.id, ruta).not.toBe("cursos-detalle")
    }
    expect(buscarRuta("/cursos/" + "a".repeat(41))).toBeUndefined()
    expect(esRutaPublica("/cursos/cm1abc")).toBe(false)
  })

  it("el acceso es el de /cursos: tutor y postulante quedan fuera", () => {
    expect(puedeAcceder("/cursos/cm1abc", "admin")).toBe(true)
    expect(puedeAcceder("/cursos/cm1abc", "coordinador")).toBe(true)
    expect(puedeAcceder("/cursos/cm1abc", "tutor")).toBe(false)
    expect(puedeAcceder("/cursos/cm1abc", "postulante")).toBe(false)
    expect(destinoSeguro("//evil.example/cursos/abc", "admin")).toBeNull()
  })
})

describe("ruta con parámetro /tutor/cursos/<id>", () => {
  it("se registra solo para el tutor y con su propia página", () => {
    const r = buscarRuta("/tutor/cursos/cm1abcdefghij0123456789")
    expect(r?.id).toBe("tutor-cursos-detalle")
    expect(r?.roles).toEqual(["tutor"])
    expect(buscarRuta("/tutor/cursos/cm1abc/")?.id).toBe("tutor-cursos-detalle")
    expect(existsSync(join(raiz, "app", "(app)", "tutor", "cursos", "[id]", "page.tsx"))).toBe(true)
    expect(buscarRuta("/tutor/cursos")?.estado).toBe("implementada")
  })

  it("no es un comodín ni es pública", () => {
    for (const ruta of ["/tutor/cursos/", "/tutor/cursos/a/b", "/tutor/cursos/..", "/tutor/cursos/%2e%2e", "/tutor/cursos//evil.example", "/tutor/cursos/A B", "/tutor/cursosX/abc", "/otra/tutor/cursos/abc"]) {
      expect(buscarRuta(ruta)?.id, ruta).not.toBe("tutor-cursos-detalle")
    }
    expect(buscarRuta("/tutor/cursos/" + "a".repeat(41))).toBeUndefined()
    expect(esRutaPublica("/tutor/cursos/cm1abc")).toBe(false)
  })

  it("solo el tutor entra; administrador, coordinador y postulante no", () => {
    expect(puedeAcceder("/tutor/cursos/cm1abc", "tutor")).toBe(true)
    expect(puedeAcceder("/tutor/cursos/cm1abc", "admin")).toBe(false)
    expect(puedeAcceder("/tutor/cursos/cm1abc", "coordinador")).toBe(false)
    expect(puedeAcceder("/tutor/cursos/cm1abc", "postulante", { situacion: { tienePostulaciones: true, tieneMatricula: true } })).toBe(false)
    expect(puedeAcceder("/tutor/cursos", "admin")).toBe(false)
    expect(puedeAcceder("/tutor/cursos", "coordinador")).toBe(false)
    expect(destinoSeguro("//evil.example/tutor/cursos/abc", "tutor")).toBeNull()
  })

  it("el tutor sigue sin entrar en /cursos/<id> y la gestión no entra en la ruta del tutor", () => {
    expect(puedeAcceder("/cursos/cm1abc", "tutor")).toBe(false)
    expect(buscarRuta("/cursos/cm1abc")?.id).toBe("cursos-detalle")
  })
})

describe("textos de rutas tras D-084 y D-097", () => {
  it("ninguna ruta cita ya la sección C de pendientes para tutores", () => {
    for (const r of RUTAS) for (const p of r.pendientes ?? []) expect(p, r.ruta).not.toMatch(/asignación de tutores|asigna y reasigna tutores/i)
    expect(buscarRuta("/estudiantes")?.descripcion).not.toMatch(/tutor/i)
  })
})

describe("rutas de grupos /tutor/grupos y /tutor/grupos/<asignaturaId>", () => {
  it("el índice está implementado y es solo del tutor", () => {
    expect(buscarRuta("/tutor/grupos")?.estado).toBe("implementada")
    expect(buscarRuta("/tutor/grupos")?.roles).toEqual(["tutor"])
    expect(existsSync(join(raiz, "app", "(app)", "tutor", "grupos", "page.tsx"))).toBe(true)
  })

  it("la ruta con parámetro se registra solo para el tutor y con su propia página", () => {
    const r = buscarRuta("/tutor/grupos/cm1abcdefghij0123456789")
    expect(r?.id).toBe("tutor-grupos-detalle")
    expect(r?.roles).toEqual(["tutor"])
    expect(r?.estado).toBe("implementada")
    expect(buscarRuta("/tutor/grupos/cm1abc/")?.id).toBe("tutor-grupos-detalle")
    expect(existsSync(join(raiz, "app", "(app)", "tutor", "grupos", "[asignaturaId]", "page.tsx"))).toBe(true)
  })

  it("no es un comodín ni es pública", () => {
    for (const ruta of ["/tutor/grupos/", "/tutor/grupos/a/b", "/tutor/grupos/..", "/tutor/grupos/%2e%2e", "/tutor/grupos//evil.example", "/tutor/grupos/A B", "/tutor/gruposX/abc", "/otra/tutor/grupos/abc"]) {
      expect(buscarRuta(ruta)?.id, ruta).not.toBe("tutor-grupos-detalle")
    }
    expect(buscarRuta("/tutor/grupos/" + "a".repeat(41))).toBeUndefined()
    expect(esRutaPublica("/tutor/grupos/cm1abc")).toBe(false)
  })

  it("solo el tutor entra; administrador, coordinador y postulante no", () => {
    expect(puedeAcceder("/tutor/grupos/cm1abc", "tutor")).toBe(true)
    expect(puedeAcceder("/tutor/grupos", "tutor")).toBe(true)
    for (const ruta of ["/tutor/grupos/cm1abc", "/tutor/grupos"]) {
      expect(puedeAcceder(ruta, "admin"), ruta).toBe(false)
      expect(puedeAcceder(ruta, "coordinador"), ruta).toBe(false)
      expect(puedeAcceder(ruta, "postulante", { situacion: { tienePostulaciones: true, tieneMatricula: true } }), ruta).toBe(false)
    }
    expect(puedeAcceder("/tutor/grupos/a/b", "tutor")).toBe(false)
    expect(destinoSeguro("//evil.example/tutor/grupos/abc", "tutor")).toBeNull()
  })
})
