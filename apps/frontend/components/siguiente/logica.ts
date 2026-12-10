import { diasHasta, proximasEntregas, type MisActividadesApi } from "@/lib/actividades/tipos"
import type { PostulacionApi } from "@/lib/postulaciones/tipos"
import type { ResumenGestionApi } from "@/lib/seguimiento/tipos"

/** Lo que muestra la banda «Lo siguiente» (D-438). Sin plazo, la banda omite la cifra grande. */
export interface DatosSiguiente {
  plazo: { valor: string; unidad: string } | null
  /** Siempre empieza por «Lo siguiente: …». */
  tarea: string
  accion: { href: string; etiqueta: string }
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** Cifra y unidad de un plazo en días de calendario (0 = hoy, negativo = ya pasó). */
export function plazoEnDias(dias: number, sufijo = ""): { valor: string; unidad: string } {
  if (dias === 0) return { valor: "Hoy", unidad: "vence hoy" }
  if (dias < 0) return { valor: String(-dias), unidad: dias === -1 ? "día de retraso" : "días de retraso" }
  return { valor: String(dias), unidad: `${dias === 1 ? "día" : "días"}${sufijo}` }
}

/** Cierre de postulaciones más próximo (sin contar los ya vencidos), como plazo; null si no hay ninguno. */
function plazoCierre(cierres: (string | null)[], ahora: Date): DatosSiguiente["plazo"] {
  const dias = cierres.flatMap((c) => (c ? [diasHasta(c, ahora)] : [])).filter((d) => d >= 0)
  return dias.length ? plazoEnDias(Math.min(...dias), " para el cierre") : null
}

/** Gestión: lo más urgente del resumen; la cifra es el plazo al cierre de la convocatoria abierta más próxima (el conteo ya está en los indicadores). */
export function siguienteGestion(
  r: Pick<ResumenGestionApi, "postulacionesEnProceso" | "entregasPorRevisar" | "compromisosVencidos">,
  cierres: (string | null)[] = [],
  ahora: Date = new Date(),
): DatosSiguiente | null {
  if (r.postulacionesEnProceso > 0)
    return {
      plazo: plazoCierre(cierres, ahora),
      tarea: `Lo siguiente: revisa ${plural(r.postulacionesEnProceso, "postulación que requiere", "postulaciones que requieren")} una acción de admisión`,
      accion: { href: "/postulaciones", etiqueta: "Revisar ahora" },
    }
  if (r.compromisosVencidos > 0)
    return {
      plazo: null,
      tarea: `Lo siguiente: da seguimiento a ${plural(r.compromisosVencidos, "compromiso vencido", "compromisos vencidos")} de la bitácora de tutoría`,
      accion: { href: "/estudiantes", etiqueta: "Ver seguimiento" },
    }
  return null
}

/** Tutor: primero lo vencido; después, estudiantes en riesgo alto. */
export function siguienteTutor(filas: { riesgo: { nivel: string | null } | null; conteos: { compromisosVencidos: number } }[]): DatosSiguiente | null {
  const vencidos = filas.reduce((s, f) => s + f.conteos.compromisosVencidos, 0)
  if (vencidos > 0)
    return {
      plazo: { valor: String(vencidos), unidad: vencidos === 1 ? "compromiso vencido" : "compromisos vencidos" },
      tarea: `Lo siguiente: da seguimiento a ${plural(vencidos, "compromiso vencido", "compromisos vencidos")} con tus estudiantes`,
      accion: { href: "/tutor/por-revisar", etiqueta: "Ver por revisar" },
    }
  const alto = filas.filter((f) => f.riesgo?.nivel === "alto").length
  if (alto > 0)
    return {
      plazo: { valor: String(alto), unidad: alto === 1 ? "estudiante en riesgo alto" : "estudiantes en riesgo alto" },
      tarea: `Lo siguiente: contacta a ${plural(alto, "estudiante en riesgo alto", "estudiantes en riesgo alto")}`,
      accion: { href: "/tutor?riesgo=alto", etiqueta: "Ver estudiantes" },
    }
  return null
}

/** Estudiante: la próxima actividad abierta aún sin entregar, por vencimiento; si todas están entregadas, no hay banda. */
export function siguienteEstudiante(cursos: MisActividadesApi["cursos"], ahora: Date): DatosSiguiente | null {
  const p = proximasEntregas(cursos, Number.MAX_SAFE_INTEGER).find((x) => x.actividad.estado !== "entregada")
  if (!p) return null
  const a = p.actividad
  return {
    plazo: plazoEnDias(diasHasta(a.fechaVencimiento.iso, ahora), " para entregar"),
    tarea: `Lo siguiente: entrega «${a.titulo}» antes del ${a.fechaVencimiento.texto}`,
    accion: { href: `/estudiante/actividades/${encodeURIComponent(a.id)}`, etiqueta: "Ir a la actividad" },
  }
}

/** Postulante: la corrección pedida; si no hay, el borrador por enviar (con el cierre de su convocatoria). */
export function siguientePostulante(postulaciones: Pick<PostulacionApi, "id" | "estado" | "convocatoria">[], ahora: Date): DatosSiguiente | null {
  const corregir = postulaciones.find((p) => p.estado === "pendiente_correccion")
  const borrador = postulaciones.find((p) => p.estado === "borrador" && p.convocatoria.estado === "abierta")
  const p = corregir ?? borrador
  if (!p) return null
  const cierre = p.convocatoria.cierrePostulaciones
  return {
    plazo: cierre ? plazoEnDias(diasHasta(cierre, ahora), " para el cierre") : null,
    tarea: corregir ? `Lo siguiente: corrige los documentos de tu postulación a ${p.convocatoria.nombre}` : `Lo siguiente: completa y envía tu postulación a ${p.convocatoria.nombre}`,
    accion: { href: `/postulante/postulaciones?p=${encodeURIComponent(p.id)}`, etiqueta: corregir ? "Corregir ahora" : "Completar postulación" },
  }
}
