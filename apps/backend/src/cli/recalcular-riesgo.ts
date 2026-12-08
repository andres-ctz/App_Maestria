/**
 * Carga inicial del riesgo académico (D-422): `pnpm recalcular-riesgo`. Calcula el riesgo de todas las matrículas vigentes y finalizadas con los
 * criterios vigentes, cada curso en su transacción, y NO envía avisos (los de «riesgo alto» solo salen de los cambios de notas). Repetible: si nada
 * cambió, no crea filas. Se ejecuta compilado (`pnpm build` antes), también en producción; solo necesita la base de datos (no arranca la API).
 *
 * ORDEN AL DESPLEGAR (D-423): migrar → `pnpm recalcular-riesgo` → levantar la API. Los avisos de riesgo Alto solo se envían cuando la matrícula ya
 * tenía una evaluación previa; si la API arrancara antes de esta carga, la primera nota publicada de cada matrícula no avisaría y la carga
 * inicial quedaría desordenada con los cambios en curso.
 */
import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { PrismaService } from '../prisma/prisma.service.js';
import { recalcularTodosLosCursos } from '../riesgo/recalcular.js';

async function main(): Promise<number> {
  dotenv.config({ path: '../../.env', quiet: true });
  dotenv.config({ path: '.env', override: true, quiet: true });
  const prisma = new PrismaService(new ConfigService());
  try {
    const r = await recalcularTodosLosCursos(prisma);
    console.log(
      `Riesgo recalculado: ${r.cursos} curso(s), ${r.matriculas} matrícula(s) evaluada(s), ${r.filasCreadas} evaluación(es) nueva(s) ` +
        `(alto ${r.porNivel.alto}, medio ${r.porNivel.medio}, bajo ${r.porNivel.bajo}, sin calcular ${r.porNivel['sin-calcular']}). No se enviaron avisos.`,
    );
    return 0;
  } catch (error) {
    console.error(`No se pudo recalcular el riesgo: ${(error as Error).message}`);
    return 1;
  } finally {
    await prisma.$disconnect();
  }
}

process.exitCode = await main();
