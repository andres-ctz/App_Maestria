import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { contextoPeticion, MAX_AGENTE_USUARIO } from '../comun/contexto-peticion.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RECURSOS_AUDITORIA, type AccionAuditoria, type InfoRecurso, type RecursoAuditoria, type RecursoConPrograma } from './catalogo.js';
import { RESOLUTORES_PROGRAMA } from './resolutor-programa.js';
import { sanear } from './sanear.js';

export interface EntradaAuditoria {
  actorId: string | null;
  /** Solo acciones del catálogo (D-331): una acción nueva se cataloga primero. */
  accion: AccionAuditoria;
  recurso: RecursoAuditoria;
  recursoId?: string;
  valorAnterior?: Prisma.InputJsonValue;
  valorNuevo?: Prisma.InputJsonValue;
  motivo?: string | null;
  /** Si falta, se toma del contexto de la petición (D-329). */
  direccionIp?: string | null;
  /**
   * Programa del evento. Si falta, se resuelve a partir del recurso en la misma transacción (D-327).
   * Hay que indicarlo explícitamente cuando el recurso se borra en la misma operación (resolver después
   * ya no es posible) y `null` fuerza «sin programa».
   */
  programaId?: string | null;
}

/** Cliente de Prisma o cliente de una transacción: la auditoría se escribe en la misma transacción que el cambio. */
type ClienteEscritura = Prisma.TransactionClient;

/** Auditoría de operaciones críticas (§16). Solo inserta; PostgreSQL impide modificar, borrar o vaciar. */
@Injectable()
export class AuditoriaService {
  constructor(private readonly prisma: PrismaService) {}

  /** Devuelve el identificador del evento (lo usa la exportación de reportes, D-348). */
  async registrar(entrada: EntradaAuditoria, cliente: ClienteEscritura = this.prisma): Promise<string> {
    // Los eventos del sistema (sin actor) no toman IP ni agente de la petición en curso (D-329).
    const contexto = entrada.actorId === null ? undefined : contextoPeticion();
    const direccionIp = entrada.direccionIp !== undefined ? entrada.direccionIp : (contexto?.direccionIp ?? null);
    const programaId = entrada.programaId !== undefined ? entrada.programaId : await this.resolverPrograma(entrada.recurso, entrada.recursoId, cliente);
    const creado = await cliente.auditoria.create({
      select: { id: true },
      data: {
        actorId: entrada.actorId,
        accion: entrada.accion,
        recurso: entrada.recurso,
        recursoId: entrada.recursoId,
        valorAnterior: entrada.valorAnterior === undefined ? undefined : sanear(entrada.valorAnterior),
        valorNuevo: entrada.valorNuevo === undefined ? undefined : sanear(entrada.valorNuevo),
        motivo: entrada.motivo ?? null,
        direccionIp: direccionIp?.slice(0, 64) ?? null,
        agenteUsuario: contexto?.agenteUsuario?.slice(0, MAX_AGENTE_USUARIO) ?? null,
        programaId,
      },
    });
    return creado?.id;
  }

  /** Programa del recurso (D-327); nulo si el recurso es global, no existe ya o no hay identificador. */
  async resolverPrograma(recurso: RecursoAuditoria, recursoId: string | undefined, cliente: ClienteEscritura): Promise<string | null> {
    if (!recursoId) return null;
    const info: InfoRecurso | undefined = RECURSOS_AUDITORIA[recurso];
    if (info?.ambito !== 'programa') return null;
    return RESOLUTORES_PROGRAMA[recurso as RecursoConPrograma](cliente, recursoId);
  }
}
