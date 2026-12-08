/**
 * Simulación para pruebas manuales: `pnpm simulacion` (ver la nota «Guion de demostración»). Crea, con datos ficticios y A TRAVÉS de los servicios de
 * la aplicación, una convocatoria abierta con postulaciones en todos los estados, otra en admisión con lista de espera y oferta vigente y un curso en
 * marcha con calificaciones, evaluación y extensión de plazo (ver `simulacion.logica.ts`). Idempotente: se identifica por el nombre fijo de sus tres
 * convocatorias y, si ya existen, no vuelve a crear nada (la base impide borrar auditoría e historial). Requiere el seed. Se niega en NODE_ENV=production.
 * Se ejecuta compilado (`pnpm build` antes).
 */
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { hashContrasena, cumplePoliticaContrasena } from '../auth/credenciales.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { crearServiciosSimulacion, prepararSimulacion } from './simulacion.logica.js';

/** Módulo mínimo: sin los módulos de la API no arrancan sus tareas periódicas durante el comando. */
@Module({ imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../../.env', '.env'] }), PrismaModule] })
class SimulacionModule {}

async function main(): Promise<number> {
  if (process.env.NODE_ENV === 'production') {
    console.error('simulacion se niega a ejecutarse con NODE_ENV=production: crea cuentas y datos ficticios solo para el entorno local.');
    return 1;
  }
  const app = await NestFactory.createApplicationContext(SimulacionModule, { logger: ['error'] });
  try {
    const config = app.get(ConfigService);
    // Se repite tras cargar los .env: NODE_ENV=production puede venir solo del archivo.
    if (config.get<string>('NODE_ENV') === 'production') {
      console.error('simulacion se niega a ejecutarse con NODE_ENV=production: crea cuentas y datos ficticios solo para el entorno local.');
      return 1;
    }
    const prisma = app.get(PrismaService);
    const contrasena = process.env.SEED_CONTRASENA_DEMO?.trim();
    if (contrasena && !cumplePoliticaContrasena(contrasena)) throw new Error('SEED_CONTRASENA_DEMO no cumple la política: 8 caracteres, mayúsculas, minúsculas y números.');
    const programas = await prisma.programa.findMany({ where: { codigo: { in: ['MIS', 'MGP'] } }, select: { id: true, codigo: true } });
    const periodo = await prisma.periodoAcademico.findUnique({ where: { codigo: '2026-II' }, select: { id: true } });
    const admin = await prisma.usuario.findUnique({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    const idDe = (codigo: string) => programas.find((x) => x.codigo === codigo)?.id;
    if (!idDe('MIS') || !idDe('MGP') || !periodo || !admin) throw new Error('Faltan los datos del seed (programas MIS y MGP, período 2026-II, administración). Ejecuta antes pnpm prisma:seed.');

    const r = await prepararSimulacion(crearServiciosSimulacion(prisma, config), {
      programas: { MIS: idDe('MIS')!, MGP: idDe('MGP')! },
      periodoId: periodo.id,
      admin: { id: admin.id, direccionIp: '::1' },
      cuentas: {
        frojas: 'frojas@posgrado.example',
        jparedes: 'jparedes@posgrado.example',
        lquishpe: 'lquishpe@posgrado.example',
        avillacis: 'avillacis@posgrado.example',
        valeria: 'valeria.gutierrez@correo.example',
        isabella: 'isabella.chavez@correo.example',
      },
      contrasenaHash: contrasena ? await hashContrasena(contrasena) : null,
      zona: config.get<string>('TIME_ZONE') ?? 'America/Guayaquil',
      registrar: (m) => console.log(m),
    });
    if (!r.creado.abierta && !r.creado.admision && !r.creado.curso) console.log('La simulación ya existe: no se creó nada nuevo.');
    console.log(
      contrasena ? 'Contraseña de todas las cuentas: la de SEED_CONTRASENA_DEMO.\n' : 'SEED_CONTRASENA_DEMO no está definida: las cuentas nuevas se crearon SIN contraseña (no pueden iniciar sesión hasta activarlas).\n',
    );
    console.table(r.filas.map((f) => ({ Cuenta: f.cuenta, Rol: f.rol, 'Qué probar': f.probar })));
    return 0;
  } catch (error) {
    console.error(`No se pudo preparar la simulación: ${(error as Error).message}`);
    return 1;
  } finally {
    await app.close();
  }
}

process.exitCode = await main();
