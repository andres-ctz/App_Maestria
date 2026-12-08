/** Grupos al azar de una evaluación (§11, fase C, D-233…D-244): filas editables, formulario del grupo y mezcla con las fijas. Sin dependencias de servidor. */
import {
  MAX_NOMBRE_GRUPO,
  MAX_PREGUNTAS_EVALUACION,
  leerPuntos,
  textoPuntos,
  type ElementoEvaluacion,
  type EvaluacionTutorApi,
  type GrupoDeEvaluacionApi,
  type PreguntaApi,
  type PreguntaDeEvaluacionApi,
  type Problema,
} from "@/lib/evaluaciones/tipos"

/** Nombre visible de un grupo: el que le puso el tutor o «Grupo N» según su posición. */
export const nombreDeGrupo = (g: { nombre: string | null; orden: number }) => g.nombre?.trim() || `Grupo ${g.orden}`
export const etiquetaGrupoIntento = (g: { nombre: string | null; orden: number }) => `Al azar · ${nombreDeGrupo(g)}`

export type ElementoVista = { tipo: "pregunta"; orden: number; pregunta: PreguntaDeEvaluacionApi } | { tipo: "grupo"; orden: number; grupo: GrupoDeEvaluacionApi }

/** Mezcla fijas y grupos por `orden` (la posición se comparte). Con el mismo orden, la fija va primero. */
export function elementosPorOrden(preguntas: PreguntaDeEvaluacionApi[], grupos: GrupoDeEvaluacionApi[]): ElementoVista[] {
  const todos: ElementoVista[] = [
    ...preguntas.map((pregunta): ElementoVista => ({ tipo: "pregunta", orden: pregunta.orden, pregunta })),
    ...grupos.map((grupo): ElementoVista => ({ tipo: "grupo", orden: grupo.orden, grupo })),
  ]
  return todos.sort((a, b) => a.orden - b.orden || (a.tipo === b.tipo ? 0 : a.tipo === "pregunta" ? -1 : 1))
}

/** «Salen 2 de 8 · 3 pts c/u» */
export const textoSalen = (cantidad: number | null, total: number, puntos: number) => `Salen ${cantidad ?? "—"} de ${total} · ${textoPuntos(puntos)} pts c/u`

// ------------------------------------------------------------------ filas editables del diálogo
export interface FilaFija {
  k: "pregunta"
  uid: number
  preguntaId: string
  enunciado: string
  tipo: PreguntaApi["tipo"]
  puntos: string
  obligatoria: boolean
}
export interface FilaGrupo {
  k: "grupo"
  uid: number
  nombre: string
  temaId: string | null
  temaNombre: string | null
  /** Lista elegida; `null` = «un tema del banco» y el servidor fija la lista al guardar. */
  preguntaIds: string[] | null
  /** M: cuántas preguntas tiene el grupo. */
  total: number
  cantidad: string
  puntos: string
  obligatoria: boolean
}
export type FilaEditable = FilaFija | FilaGrupo

let contador = 0
export const nuevoUid = () => ++contador

export const aTextoPuntos = (n: number) => String(n).replace(".", ",")

export function filasIniciales(e: Pick<EvaluacionTutorApi, "preguntas" | "grupos">): FilaEditable[] {
  return elementosPorOrden(e.preguntas, e.grupos).map((x): FilaEditable =>
    x.tipo === "pregunta"
      ? { k: "pregunta", uid: nuevoUid(), preguntaId: x.pregunta.preguntaId, enunciado: x.pregunta.enunciado, tipo: x.pregunta.tipo, puntos: aTextoPuntos(x.pregunta.puntos), obligatoria: x.pregunta.obligatoria }
      : {
          k: "grupo",
          uid: nuevoUid(),
          nombre: x.grupo.nombre ?? "",
          temaId: x.grupo.tema?.id ?? null,
          temaNombre: x.grupo.tema?.nombre ?? null,
          // Se reenvía la lista que devuelve el detalle: así no cambia sola si el tema ganó preguntas.
          preguntaIds: x.grupo.preguntas.map((p) => p.preguntaId),
          total: x.grupo.preguntas.length,
          cantidad: String(x.grupo.cantidad),
          puntos: aTextoPuntos(x.grupo.puntos),
          obligatoria: x.grupo.obligatoria,
        },
  )
}

/** Ids de pregunta que ocupa una fila (las de un grupo por tema se sacan del banco). */
export function idsDeFila(f: FilaEditable, banco: PreguntaApi[]): string[] {
  if (f.k === "pregunta") return [f.preguntaId]
  return f.preguntaIds ?? banco.filter((p) => !p.archivada && p.tema?.id === f.temaId).map((p) => p.id)
}

export const entero = (t: string) => (/^\d{1,3}$/.test(t.trim()) ? Number(t.trim()) : null)

/** Pasa las filas al cuerpo del PUT; devuelve el texto del primer problema si algo no se puede leer. */
export function elementosDeFilas(filas: FilaEditable[]): { ok: true; elementos: ElementoEvaluacion[] } | { ok: false; mensaje: string } {
  const elementos: ElementoEvaluacion[] = []
  for (const f of filas) {
    const puntos = leerPuntos(f.puntos)
    if (puntos === null) return { ok: false, mensaje: "Los puntos de cada pregunta van de 0,01 a 9.999,99, con hasta 2 decimales." }
    if (f.k === "pregunta") {
      elementos.push({ tipo: "pregunta", preguntaId: f.preguntaId, puntos, obligatoria: f.obligatoria })
      continue
    }
    const cantidad = entero(f.cantidad)
    if (cantidad === null || cantidad < 1 || cantidad > MAX_PREGUNTAS_EVALUACION) return { ok: false, mensaje: `La cantidad de cada grupo va de 1 a ${MAX_PREGUNTAS_EVALUACION}.` }
    if (cantidad > f.total) return { ok: false, mensaje: "Un grupo no puede sortear más preguntas de las que tiene." }
    const nombre = f.nombre.trim()
    elementos.push({
      tipo: "grupo",
      ...(nombre ? { nombre } : {}),
      ...(f.temaId ? { temaId: f.temaId } : {}),
      ...(f.preguntaIds ? { preguntaIds: f.preguntaIds } : {}),
      cantidad,
      puntos,
      obligatoria: f.obligatoria,
    })
  }
  return { ok: true, elementos }
}

// ------------------------------------------------------------------ formulario «Añadir grupo al azar»
export interface DatosGrupoNuevo {
  origen: "tema" | "preguntas"
  temaId: string
  /** Preguntas disponibles del tema elegido (M). */
  disponiblesDelTema: number
  /** Preguntas del tema elegido que ya están en la evaluación (fijas u otro grupo). */
  ocupadasDelTema?: number
  seleccion: string[]
  cantidad: string
  puntos: string
  nombre: string
}

/** Problemas del formulario del grupo, uno por campo (`origen`, `cantidad`, `puntos`, `nombre`), en el orden del formulario. */
export function revisarGrupoNuevo(d: DatosGrupoNuevo): Problema[] {
  const problemas: Problema[] = []
  const total = d.origen === "tema" ? d.disponiblesDelTema : d.seleccion.length
  if (d.origen === "tema" && !d.temaId) problemas.push({ campo: "origen", mensaje: "Elige un tema del banco." })
  else if (d.origen === "tema" && total === 0) problemas.push({ campo: "origen", mensaje: "El tema no tiene preguntas disponibles (las archivadas no cuentan)." })
  else if (d.origen === "tema" && (d.ocupadasDelTema ?? 0) > 0) {
    const n = d.ocupadasDelTema!
    problemas.push({ campo: "origen", mensaje: `${n} ${n === 1 ? "pregunta de este tema ya está" : "preguntas de este tema ya están"} en la evaluación: quítalas o elige las preguntas a mano.` })
  }
  else if (d.origen === "preguntas" && total === 0) problemas.push({ campo: "origen", mensaje: "Marca al menos una pregunta del banco." })
  const cantidad = entero(d.cantidad)
  if (cantidad === null || cantidad < 1) problemas.push({ campo: "cantidad", mensaje: "Escribe cuántas preguntas salen: un número entero desde 1." })
  else if (cantidad > MAX_PREGUNTAS_EVALUACION) problemas.push({ campo: "cantidad", mensaje: `Un grupo sortea como mucho ${MAX_PREGUNTAS_EVALUACION} preguntas.` })
  else if (total > 0 && cantidad > total) problemas.push({ campo: "cantidad", mensaje: `El grupo tiene ${total} ${total === 1 ? "pregunta" : "preguntas"}: no pueden salir ${cantidad}.` })
  if (leerPuntos(d.puntos) === null) problemas.push({ campo: "puntos", mensaje: "Los puntos por pregunta van de 0,01 a 9.999,99, con hasta 2 decimales." })
  if (Array.from(d.nombre.trim()).length > MAX_NOMBRE_GRUPO) problemas.push({ campo: "nombre", mensaje: `El nombre admite hasta ${MAX_NOMBRE_GRUPO} caracteres.` })
  return problemas
}

/** Fila del grupo ya validado (llamar solo con `revisarGrupoNuevo` vacío). */
export function filaDeGrupoNuevo(d: DatosGrupoNuevo, temaNombre: string | null): FilaGrupo {
  return {
    k: "grupo",
    uid: nuevoUid(),
    nombre: d.nombre.trim(),
    temaId: d.origen === "tema" ? d.temaId : null,
    temaNombre: d.origen === "tema" ? temaNombre : null,
    preguntaIds: d.origen === "tema" ? null : [...d.seleccion],
    total: d.origen === "tema" ? d.disponiblesDelTema : d.seleccion.length,
    cantidad: String(entero(d.cantidad)),
    puntos: aTextoPuntos(leerPuntos(d.puntos)!),
    obligatoria: false,
  }
}
