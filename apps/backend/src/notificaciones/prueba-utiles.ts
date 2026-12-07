import type { PrismaService } from '../prisma/prisma.service.js';
import type { NotificacionesService } from './notificaciones.service.js';

/**
 * Utilidades de las pruebas de integración de notificaciones. Cada pasada del procesador toma como mucho
 * `LOTE_EVENTOS` eventos, del más antiguo al más nuevo, y otras suites dejan eventos pendientes: una sola pasada puede no
 * llegar a los eventos de la prueba.
 */

/** Procesa hasta que todos los eventos dados tengan `procesadoEn` (máx. 50 pasadas); falla si no lo logra. */
export async function procesarHasta(notificaciones: NotificacionesService, prisma: PrismaService, ...eventoIds: string[]): Promise<void> {
  for (let i = 0; i < 50; i += 1) {
    await notificaciones.procesarPendientes();
    if ((await prisma.eventoNotificacion.count({ where: { id: { in: eventoIds }, procesadoEn: null } })) === 0) return;
  }
  throw new Error(`Los eventos ${eventoIds.join(', ')} no se procesaron tras 50 pasadas.`);
}

/** Procesa todo lo pendiente (máx. 50 pasadas): para pruebas que no conocen los ids de sus eventos. */
export async function procesarTodo(notificaciones: NotificacionesService): Promise<void> {
  for (let i = 0; i < 50; i += 1) {
    const r = await notificaciones.procesarPendientes();
    if (r.eventos === 0 && r.fallidos === 0) return;
  }
}
