import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface EntradaAuditoria {
  actorId: string | null;
  accion: string;
  recurso: string;
  recursoId?: string;
  valorAnterior?: Prisma.InputJsonValue;
  valorNuevo?: Prisma.InputJsonValue;
  motivo?: string | null;
  direccionIp?: string | null;
}

/** Cliente de Prisma o cliente de una transacción: la auditoría se escribe en la misma transacción que el cambio. */
type ClienteEscritura = Pick<PrismaService, 'auditoria'>;

/** Auditoría de operaciones críticas (§16). Solo inserta; PostgreSQL impide modificar o borrar. */
@Injectable()
export class AuditoriaService {
  constructor(private readonly prisma: PrismaService) {}

  async registrar(entrada: EntradaAuditoria, cliente: ClienteEscritura = this.prisma): Promise<void> {
    await cliente.auditoria.create({
      data: {
        actorId: entrada.actorId,
        accion: entrada.accion,
        recurso: entrada.recurso,
        recursoId: entrada.recursoId,
        valorAnterior: entrada.valorAnterior,
        valorNuevo: entrada.valorNuevo,
        motivo: entrada.motivo ?? null,
        direccionIp: entrada.direccionIp?.slice(0, 64) ?? null,
      },
    });
  }
}
