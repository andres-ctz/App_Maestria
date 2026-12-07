import type { Prisma } from '../generated/prisma/client.js';
import { escribirEvento } from '../notificaciones/notificaciones.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { canonico, CRITERIOS_RIESGO_VIGENTES, type CriteriosRiesgo, type IndicadoresRiesgo, type NivelRiesgo } from '../seguimiento/riesgo.js';
import { datosRiesgoDelCurso } from './datos.js';

type Tx = Prisma.TransactionClient;

const ESTADOS_QUE_SE_CALCULAN = ['vigente', 'finalizada'] as const;

export interface OpcionesRecalculo {
  /** El curso (o su asignatura: se resuelve el curso, porque el nivel es el del curso entero, D-390). */
  cursoId?: string;
  asignaturaId?: string;
  /** Limita a estas matrículas (una nota cambiada afecta a pocas); sin ella, todas las vigentes y finalizadas del curso. */
  matriculaIds?: string[];
  /** Avisa de las asignaturas que suben a Alto (D-393, D-417). `false` al publicar el cierre (ya llega «resultados publicados») y en la carga inicial. */
  notificar?: boolean;
  ahora?: Date;
}

export interface ResultadoRecalculo {
  /** Matrículas evaluadas (vigentes o finalizadas del alcance pedido). */
  evaluadas: number;
  /** Las que ya tenían la misma evaluación, o «Sin calcular» sin nada que guardar. */
  sinCambios: number;
  creadas: Array<{ matriculaId: string; evaluacionRiesgoId: string; nivel: NivelRiesgo | null }>;
}

/**
 * Bloquea (FOR NO KEY UPDATE, una consulta, por id ascendente) las matrículas vigentes o finalizadas de la lista y devuelve las que quedaron
 * bloqueadas; vuelve a filtrar el estado (un retiro simultáneo pudo ganar el bloqueo). Quien escribe sobre una entrega o un intento con las
 * notas ya publicadas la llama ANTES de bloquear la entrega o el intento: el orden de la rendición y del envío es matrícula → entrega o intento,
 * y así el recálculo del riesgo no se cruza con ellos.
 */
export async function bloquearMatriculasDeRiesgo(tx: Tx, matriculaIds: string[]): Promise<string[]> {
  if (!matriculaIds.length) return [];
  const filas = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM matriculas WHERE id = ANY(${[...new Set(matriculaIds)]}::text[]) AND estado IN ('vigente', 'finalizada') ORDER BY id FOR NO KEY UPDATE`;
  return filas.map((f) => f.id);
}

const VACIO: ResultadoRecalculo = { evaluadas: 0, sinCambios: 0, creadas: [] };

/**
 * Recalcula el riesgo de un curso dentro de la transacción de quien cambia las notas (D-398). Bloquea las matrículas alcanzadas con
 * `FOR NO KEY UPDATE`, siempre por id ascendente y como ÚLTIMO bloqueo de la transacción (después de convocatoria, plan, elemento y asignatura,
 * y de los de la entrega o el intento): así dos recálculos del mismo curso se serializan y el segundo lee lo que el primero dejó. Lee en bloque
 * (consultas fijas, sin una por matrícula). Historial solo de inserción (D-399): una fila nueva solo si cambia el nivel, los indicadores o la
 * versión, y entonces mueve `Matricula.riesgoActualId`. Una matrícula sin evaluación previa que sigue «Sin calcular» no guarda nada.
 */
export async function recalcularRiesgo(tx: Tx, opciones: OpcionesRecalculo, criterios: CriteriosRiesgo = CRITERIOS_RIESGO_VIGENTES): Promise<ResultadoRecalculo> {
  const cursoId = opciones.cursoId ?? (opciones.asignaturaId ? (await tx.asignatura.findUnique({ where: { id: opciones.asignaturaId }, select: { cursoId: true } }))?.cursoId : undefined);
  if (!cursoId || (opciones.matriculaIds && !opciones.matriculaIds.length)) return VACIO;
  const ahora = opciones.ahora ?? new Date();

  const candidatas = await tx.matricula.findMany({
    where: { estado: { in: [...ESTADOS_QUE_SE_CALCULAN] }, convocatoria: { curso: { id: cursoId } }, ...(opciones.matriculaIds ? { id: { in: opciones.matriculaIds } } : {}) },
    select: { id: true },
  });
  if (!candidatas.length) return VACIO;
  const ids = await bloquearMatriculasDeRiesgo(
    tx,
    candidatas.map((m) => m.id),
  );
  if (!ids.length) return VACIO;

  // Con el bloqueo tomado, se lee: lo que otra transacción confirmó antes ya se ve.
  const [datos, previas] = await Promise.all([
    datosRiesgoDelCurso(tx, cursoId, ids),
    tx.matricula.findMany({ where: { id: { in: ids } }, select: { id: true, riesgoActual: { select: { nivel: true, indicadores: true, versionCriterios: true } } } }),
  ]);
  const previaDe = new Map(previas.map((p) => [p.id, p.riesgoActual]));

  const nuevas: Array<{ matriculaId: string; nivel: NivelRiesgo | null; explicacion: string; indicadores: IndicadoresRiesgo; tuvoPrevia: boolean; previaIndicadores: unknown }> = [];
  for (const matriculaId of ids) {
    const r = criterios.evaluar(datos.get(matriculaId)!);
    const previa = previaDe.get(matriculaId) ?? null;
    const indicadores = canonico(JSON.parse(JSON.stringify(r.indicadores))) as IndicadoresRiesgo;
    if (previa) {
      if (previa.nivel === r.nivel && previa.versionCriterios === criterios.version && JSON.stringify(canonico(previa.indicadores)) === JSON.stringify(indicadores)) continue;
    } else if (r.nivel === null) continue;
    nuevas.push({ matriculaId, nivel: r.nivel, explicacion: r.explicacion, indicadores, tuvoPrevia: previa !== null, previaIndicadores: previa?.indicadores });
  }
  if (!nuevas.length) return { evaluadas: ids.length, sinCambios: ids.length, creadas: [] };

  const filas = await tx.evaluacionRiesgo.createManyAndReturn({
    data: nuevas.map((n) => ({ matriculaId: n.matriculaId, nivel: n.nivel, indicadores: n.indicadores as unknown as Prisma.InputJsonValue, explicacion: n.explicacion, versionCriterios: criterios.version, calculadoEn: ahora })),
    select: { id: true, matriculaId: true, nivel: true },
  });
  const idDe = new Map(filas.map((f) => [f.matriculaId, f.id]));
  await tx.$executeRaw`
    UPDATE matriculas m SET riesgo_actual_id = v.evaluacion_id
    FROM unnest(${filas.map((f) => f.matriculaId)}::text[], ${filas.map((f) => f.id)}::text[]) AS v(matricula_id, evaluacion_id)
    WHERE m.id = v.matricula_id`;

  if (opciones.notificar !== false) {
    // D-423: sin evaluación previa no se avisa; y la subida se compara con el último nivel CALCULABLE de cada asignatura (se saltan los
    // periodos «Sin calcular»: Alto → Sin calcular → Alto no vuelve a avisar). El historial solo se lee si alguna asignatura sube a Alto
    // desde «Sin calcular» o sin dato en la evaluación anterior.
    const necesitanHistorial = nuevas.filter((n) => n.tuvoPrevia && n.indicadores.asignaturas.some((a) => a.nivel === 'alto' && nivelEnIndicadores(n.previaIndicadores, a.asignaturaId) !== 'calculable'));
    const historial = new Map<string, unknown[]>();
    if (necesitanHistorial.length) {
      const ids = necesitanHistorial.map((n) => n.matriculaId);
      const viejas = await tx.evaluacionRiesgo.findMany({
        where: { matriculaId: { in: ids }, id: { notIn: filas.map((f) => f.id) } },
        select: { matriculaId: true, indicadores: true },
        orderBy: [{ calculadoEn: 'desc' }, { id: 'desc' }],
      });
      for (const v of viejas) historial.set(v.matriculaId, [...(historial.get(v.matriculaId) ?? []), v.indicadores]);
    }
    for (const n of nuevas) {
      if (!n.tuvoPrevia) continue;
      const evaluacionRiesgoId = idDe.get(n.matriculaId)!;
      // D-393: una vez por cada subida a Alto de una asignatura (no por cada recálculo): solo las que no eran Alto en la evaluación anterior.
      for (const a of n.indicadores.asignaturas) {
        if (a.nivel !== 'alto' || ultimoNivelCalculable([n.previaIndicadores, ...(historial.get(n.matriculaId) ?? [])], a.asignaturaId) === 'alto') continue;
        const datosEvento = { matriculaId: n.matriculaId, asignaturaId: a.asignaturaId, evaluacionRiesgoId };
        const clave = `riesgo.alto:${evaluacionRiesgoId}:${a.asignaturaId}`;
        await escribirEvento(tx, { tipo: 'riesgo_alto_estudiante', claveEvento: clave, recurso: 'evaluacion_riesgo', recursoId: evaluacionRiesgoId, datos: datosEvento });
        for (const audiencia of ['tutores', 'coordinacion'] as const) {
          await escribirEvento(tx, { tipo: 'riesgo_alto_seguimiento', claveEvento: `${clave}:${audiencia}`, recurso: 'evaluacion_riesgo', recursoId: evaluacionRiesgoId, datos: { ...datosEvento, audiencia } });
        }
      }
    }
  }
  return {
    evaluadas: ids.length,
    sinCambios: ids.length - filas.length,
    creadas: filas.map((f) => ({ matriculaId: f.matriculaId, evaluacionRiesgoId: f.id, nivel: f.nivel })),
  };
}

type AsignaturaGuardada = { asignaturaId: string; nivel: string };
function asignaturasDe(indicadores: unknown): AsignaturaGuardada[] {
  return (indicadores as { asignaturas?: AsignaturaGuardada[] } | null | undefined)?.asignaturas ?? [];
}

function nivelEnIndicadores(indicadores: unknown, asignaturaId: string): 'calculable' | 'sin-calcular' {
  const a = asignaturasDe(indicadores).find((x) => x.asignaturaId === asignaturaId);
  return a && a.nivel !== 'sin-calcular' ? 'calculable' : 'sin-calcular';
}

/** Nivel de la asignatura en la evaluación más reciente donde se pudo calcular (las listas vienen de la más nueva a la más antigua). */
function ultimoNivelCalculable(evaluaciones: unknown[], asignaturaId: string): string | null {
  for (const ind of evaluaciones) {
    const a = asignaturasDe(ind).find((x) => x.asignaturaId === asignaturaId);
    if (a && a.nivel !== 'sin-calcular') return a.nivel;
  }
  return null;
}

export interface ResumenCarga {
  cursos: number;
  matriculas: number;
  filasCreadas: number;
  porNivel: Record<'alto' | 'medio' | 'bajo' | 'sin-calcular', number>;
}

/**
 * Carga inicial (D-422): recalcula todos los cursos con matrículas vigentes o finalizadas, cada uno en su transacción y SIN avisos.
 * Repetible: si nada cambió no crea filas. `soloCursoIds` limita la carga a esos cursos (pruebas).
 */
export async function recalcularTodosLosCursos(prisma: Pick<PrismaService, '$transaction' | 'curso'>, ahora: Date = new Date(), soloCursoIds?: string[]): Promise<ResumenCarga> {
  const cursos = await prisma.curso.findMany({
    where: { ...(soloCursoIds && { id: { in: soloCursoIds } }), convocatoria: { matriculas: { some: { estado: { in: [...ESTADOS_QUE_SE_CALCULAN] } } } } },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  const resumen: ResumenCarga = { cursos: cursos.length, matriculas: 0, filasCreadas: 0, porNivel: { alto: 0, medio: 0, bajo: 0, 'sin-calcular': 0 } };
  for (const { id: cursoId } of cursos) {
    const r = await prisma.$transaction((tx) => recalcularRiesgo(tx, { cursoId, notificar: false, ahora }), { timeout: 120_000, maxWait: 30_000 });
    resumen.matriculas += r.evaluadas;
    resumen.filasCreadas += r.creadas.length;
    for (const c of r.creadas) resumen.porNivel[c.nivel ?? 'sin-calcular'] += 1;
  }
  return resumen;
}
