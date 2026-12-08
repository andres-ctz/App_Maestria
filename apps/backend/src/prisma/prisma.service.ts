import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * La sesión de PostgreSQL trabaja SIEMPRE en UTC. `@prisma/adapter-pg` envía las fechas como hora UTC sin desfase
 * («2026-12-02 23:16:11.470»): con la zona de la base en America/Guayaquil se guardaban 5 h adelantadas (y se leían con el mismo
 * error, por eso la aplicación no lo notaba, pero sí el SQL directo y `now()`). Lo comprueba `prisma.integracion.spec.ts`.
 */
export const OPCIONES_SESION_PG = '-c TimeZone=UTC';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: ConfigService) {
    const connectionString = config.getOrThrow<string>('DATABASE_URL');
    const adapter = new PrismaPg({ connectionString, options: OPCIONES_SESION_PG });
    super({ adapter });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
