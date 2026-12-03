import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Tx } from './comun.js';
import { esRespondida, notaSobre100, puntuarCerrada, sumarPuntos, type OrigenFin } from './reglas.js';

const num = (d: Prisma.Decimal | number): number => Number(d);

/**
 * Califica y finaliza el intento DENTRO de la transacción de quien llama, con el intento ya bloqueado FOR UPDATE: puntúa cada
 * pregunta contra la versión fotografiada, deja la respuesta vacía (no respondida, 0 puntos) donde falte, calcula la nota
 * automática (borrador, D-195) y audita. `quien` nulo = el sistema sin persona (tiempo o cierre general).
 */
export async function finalizarIntento(
  tx: Tx,
  auditoria: AuditoriaService,
  intentoId: string,
  finalizadoEn: Date,
  origen: OrigenFin,
  quien: { id: string; direccionIp?: string | null } | null,
  motivo?: string,
): Promise<void> {
  const preguntas = await tx.preguntaIntento.findMany({
    where: { intentoId },
    orderBy: { ordenMostrado: 'asc' },
    select: { id: true, puntos: true, versionPregunta: { select: { tipo: true, opciones: { select: { id: true, correcta: true } } } }, respuesta: { select: { id: true, opcionesElegidas: true } } },
  });
  const obtenidos: number[] = [];
  const posibles: number[] = [];
  let sinResponder = 0;
  for (const p of preguntas) {
    const elegidas = p.respuesta?.opcionesElegidas ?? [];
    if (!esRespondida(elegidas)) sinResponder += 1;
    const correctas = p.versionPregunta.opciones.filter((o) => o.correcta).map((o) => o.id);
    const r = puntuarCerrada(p.versionPregunta.tipo, correctas, elegidas, num(p.puntos));
    obtenidos.push(r.puntos);
    posibles.push(num(p.puntos));
    if (p.respuesta) await tx.respuestaIntento.update({ where: { id: p.respuesta.id }, data: { puntosObtenidos: r.puntos, correcta: r.correcta } });
    else await tx.respuestaIntento.create({ data: { preguntaIntentoId: p.id, opcionesElegidas: [], guardadoEn: finalizadoEn, puntosObtenidos: 0, correcta: false } });
  }
  const totalObtenido = sumarPuntos(obtenidos);
  const totalPosible = sumarPuntos(posibles);
  const nota = notaSobre100(totalObtenido, totalPosible);
  await tx.intentoEvaluacion.update({
    where: { id: intentoId },
    data: { estado: 'finalizado', finalizadoEn, origenFin: origen, puntosObtenidos: totalObtenido, notaAutomatica: nota, pendienteRevision: false },
  });
  await auditoria.registrar(
    {
      actorId: quien?.id ?? null,
      accion: origen === 'estudiante' ? 'evaluacion.intento_enviado' : 'evaluacion.intento_cerrado_automaticamente',
      recurso: 'intento_evaluacion',
      recursoId: intentoId,
      valorNuevo: { origen, finalizadoEn: finalizadoEn.toISOString(), puntosObtenidos: totalObtenido, puntosPosibles: totalPosible, notaAutomatica: nota, sinResponder, ...(quien ? {} : { origenActor: 'sistema' }) },
      motivo: motivo ?? null,
      direccionIp: quien?.direccionIp,
    },
    tx,
  );
}

/**
 * D-207: al pasar el curso a Suspendido, Finalizado o Cancelado, cierra con lo guardado los intentos en curso de sus evaluaciones
 * (`finalizadoEn = min(ahora, límite)`, origen `sistema`). Va en la transacción del cambio de estado, que ya tiene la convocatoria
 * bloqueada (convocatoria → intento FOR UPDATE, el orden de la rendición). Devuelve cuántos cerró.
 */
export async function cerrarIntentosDelCurso(
  tx: Tx,
  auditoria: AuditoriaService,
  convocatoriaId: string,
  ahora: Date,
  quien: { id: string; direccionIp?: string | null },
  motivo: string,
): Promise<number> {
  const filas = await tx.intentoEvaluacion.findMany({
    where: { estado: 'en_curso', evaluacion: { asignatura: { curso: { convocatoriaId } } } },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  let cerrados = 0;
  for (const { id } of filas) {
    await tx.$queryRaw`SELECT id FROM intentos_evaluacion WHERE id = ${id} FOR UPDATE`;
    const i = await tx.intentoEvaluacion.findUnique({ where: { id }, select: { estado: true, limiteEn: true } });
    if (!i || i.estado !== 'en_curso') continue;
    const fin = new Date(Math.min(ahora.getTime(), i.limiteEn.getTime()));
    await finalizarIntento(tx, auditoria, id, fin, 'sistema', quien, motivo);
    cerrados += 1;
  }
  return cerrados;
}
