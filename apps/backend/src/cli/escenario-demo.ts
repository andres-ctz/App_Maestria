/**
 * Escenario de demostración reproducible: `pnpm escenario-demo` (promedio final, reporte final en PDF y riesgo académico; ver la nota «Guion de
 * demostración»). Crea los datos ficticios A TRAVÉS de los servicios de la aplicación (ver `escenario-demo.logica.ts`). Idempotente: se identifica
 * por el nombre fijo de sus dos convocatorias y, si ya existen, no vuelve a crear nada. `--recrear` NO borra: la base lo impide (auditoría e historial
 * inalterables) y el comando solo avisa de que el escenario ya existe. Se niega en NODE_ENV=production. Se ejecuta compilado (`pnpm build` antes).
 */
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { hashContrasena, cumplePoliticaContrasena } from '../auth/credenciales.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { crearServicios, NOMBRE_CURSO_A, NOMBRE_CURSO_B, prepararEscenarioDemo } from './escenario-demo.logica.js';

/** Módulo mínimo: sin los módulos de la API no arrancan sus tareas periódicas durante el comando. */
@Module({ imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../../.env', '.env'] }), PrismaModule] })
class EscenarioDemoModule {}

const TUTORA = 'lquishpe@posgrado.example';

async function main(): Promise<number> {
  if (process.env.NODE_ENV === 'production') {
    console.error('escenario-demo se niega a ejecutarse con NODE_ENV=production: crea cuentas y datos ficticios solo para el entorno local.');
    return 1;
  }
  const recrear = process.argv.slice(2).includes('--recrear');
  const app = await NestFactory.createApplicationContext(EscenarioDemoModule, { logger: ['error'] });
  try {
    const config = app.get(ConfigService);
    // Se repite tras cargar los .env: NODE_ENV=production puede venir solo del archivo.
    if (config.get<string>('NODE_ENV') === 'production') {
      console.error('escenario-demo se niega a ejecutarse con NODE_ENV=production: crea cuentas y datos ficticios solo para el entorno local.');
      return 1;
    }
    const prisma = app.get(PrismaService);
    const contrasena = process.env.SEED_CONTRASENA_DEMO?.trim();
    if (contrasena && !cumplePoliticaContrasena(contrasena)) throw new Error('SEED_CONTRASENA_DEMO no cumple la política: 8 caracteres, mayúsculas, minúsculas y números.');
    const programa = await prisma.programa.findUnique({ where: { codigo: 'MGP' }, select: { id: true } });
    const periodo = await prisma.periodoAcademico.findUnique({ where: { codigo: '2026-II' }, select: { id: true } });
    const admin = await prisma.usuario.findUnique({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    if (!programa || !periodo || !admin) throw new Error('Faltan los datos del seed (programa MGP, período 2026-II, administración). Ejecuta antes pnpm prisma:seed.');

    const existentes = await prisma.convocatoria.count({ where: { programaId: programa.id, nombre: { in: [NOMBRE_CURSO_A, NOMBRE_CURSO_B] } } });
    if (recrear && existentes > 0) {
      console.log('El escenario ya existe y --recrear NO borra nada: la base de datos impide eliminar la auditoría y el historial. Se muestra lo que hay.');
    }
    const r = await prepararEscenarioDemo(crearServicios(prisma, config), {
      programaId: programa.id,
      periodoId: periodo.id,
      admin: { id: admin.id, direccionIp: '::1' },
      tutorCorreo: TUTORA,
      contrasenaHash: contrasena ? await hashContrasena(contrasena) : null,
      registrar: (m) => console.log(m),
    });
    if (!r.creado.cursoA && !r.creado.cursoB) console.log('El escenario ya existe: no se creó nada nuevo.');
    console.log(
      contrasena ? 'Contraseña de las cuentas: la de SEED_CONTRASENA_DEMO.' : 'SEED_CONTRASENA_DEMO no está definida: las cuentas se crearon SIN contraseña (no pueden iniciar sesión hasta activarlas).',
    );
    console.log(`Tutora: ${TUTORA}. Programa: Maestría en Gestión Pública (coordinación del seed).\n`);
    console.table(r.filas.map((f) => ({ Cuenta: f.cuenta, Nombre: f.nombre, Curso: f.curso, Esperado: f.esperado, Obtenido: f.obtenido, Coincide: f.coincide ? 'sí' : 'NO' })));
    return r.filas.every((f) => f.coincide) ? 0 : 1;
  } catch (error) {
    console.error(`No se pudo preparar el escenario: ${(error as Error).message}`);
    return 1;
  } finally {
    await app.close();
  }
}

process.exitCode = await main();
