import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { PrismaService } from './prisma.service.js';

/**
 * Zona horaria de la conexión (solo con PRUEBAS_BD=true): un instante que envía la aplicación debe guardarse tal cual, sea cual
 * sea la zona configurada en la base. Antes quedaba desplazado por la zona de la sesión (5 h con America/Guayaquil).
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('PrismaService — instantes sin desfase (base local)', () => {
  let prisma: PrismaService;

  beforeAll(() => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('un Date enviado como parámetro coincide con now() de la base y se lee igual', async () => {
    const ahora = new Date();
    const [r] = await prisma.$queryRaw<{ diferencia: number; leido: Date; epoch: number }[]>`
      SELECT EXTRACT(EPOCH FROM (${ahora}::timestamptz - now()))::float AS diferencia, ${ahora}::timestamptz AS leido,
             EXTRACT(EPOCH FROM ${ahora}::timestamptz)::float AS epoch`;
    expect(Math.abs(r!.diferencia)).toBeLessThan(60);
    expect(r!.leido.toISOString()).toBe(ahora.toISOString());
    expect(r!.epoch * 1000).toBeCloseTo(ahora.getTime(), -1);
  });
});
