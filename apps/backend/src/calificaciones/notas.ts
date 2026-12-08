import { calificacionQueCuenta } from '../actividades/reglas.js';
import type { Prisma } from '../generated/prisma/client.js';
import { notaDeActividad, notaDeEvaluacion } from './reglas.js';

type Tx = Prisma.TransactionClient;

export interface ElementoDeNota {
  tipo: 'actividad' | 'evaluacion';
  id: string;
}

/** Clave de una nota en el mapa de `notasPorElemento`. */
export const claveNota = (matriculaId: string, tipo: ElementoDeNota['tipo'], id: string): string => `${matriculaId}|${tipo}|${id}`;

/**
 * Nota de cada matrícula en cada actividad o evaluación dada, en dos consultas (sin una por matrícula): la del intento que cuenta, con su ajuste
 * individual (D-167); «Sin entrega» y «No rendida» valen 0. Solo trae las que existen; el que no tiene calificación no figura. No mira si el
 * elemento está publicado: eso lo decide quien llama. Función pura de la transacción (sin inyección), compartida por el cálculo provisional y el riesgo.
 */
export async function notasPorElemento(tx: Tx, elementos: ElementoDeNota[], matriculaIds: string[]): Promise<Map<string, Prisma.Decimal>> {
  const actividadIds = elementos.filter((e) => e.tipo === 'actividad').map((e) => e.id);
  const evaluacionIds = elementos.filter((e) => e.tipo === 'evaluacion').map((e) => e.id);
  const [integrantes, calificacionesEv] = await Promise.all([
    actividadIds.length && matriculaIds.length
      ? tx.integranteCalificacion.findMany({
          where: { matriculaId: { in: matriculaIds }, calificacion: { entrega: { actividadId: { in: actividadIds } } } },
          select: { matriculaId: true, notaAjustada: true, calificacion: { select: { id: true, nota: true, sinEntrega: true, intento: { select: { enviadoEn: true } }, entrega: { select: { actividadId: true } } } } },
        })
      : [],
    evaluacionIds.length && matriculaIds.length
      ? tx.calificacionEvaluacion.findMany({ where: { evaluacionId: { in: evaluacionIds }, matriculaId: { in: matriculaIds } }, select: { evaluacionId: true, matriculaId: true, noRendida: true, nota: true } })
      : [],
  ]);

  const porActividad = new Map<string, typeof integrantes>();
  for (const f of integrantes) {
    const clave = claveNota(f.matriculaId, 'actividad', f.calificacion.entrega.actividadId);
    porActividad.set(clave, [...(porActividad.get(clave) ?? []), f]);
  }
  const notas = new Map<string, Prisma.Decimal>();
  for (const [clave, lista] of porActividad) {
    const elegida = calificacionQueCuenta(lista.map((f) => ({ calificacionId: f.calificacion.id, sinEntrega: f.calificacion.sinEntrega, enviadoEn: f.calificacion.intento?.enviadoEn ?? null, fila: f })));
    if (elegida) notas.set(clave, notaDeActividad(elegida.fila.calificacion.nota, elegida.fila.notaAjustada));
  }
  for (const c of calificacionesEv) notas.set(claveNota(c.matriculaId, 'evaluacion', c.evaluacionId), notaDeEvaluacion(c));
  return notas;
}
