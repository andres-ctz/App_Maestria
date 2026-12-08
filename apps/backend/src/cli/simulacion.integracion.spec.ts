import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { PrismaService } from '../prisma/prisma.service.js';
import { crearServiciosSimulacion, NOMBRE_ABIERTA, NOMBRE_ADMISION, NOMBRE_CURSO, prepararSimulacion, type ParametrosSimulacion, type ServiciosSimulacion } from './simulacion.logica.js';

/**
 * `pnpm simulacion` contra la base de PRUEBAS (DATABASE_URL_PRUEBAS, ver jest.entorno-pruebas.cjs). Solo con PRUEBAS_BD=true:
 *   pnpm test:bd -- simulacion.integracion
 * Necesita el seed y ClamAV (sube PDF de verdad). A diferencia de las demás suites NO borra lo que crea: la base lo impide (auditoría e
 * historial inalterables) y el comando es idempotente, así que la primera ejecución crea la simulación en la base de pruebas y las siguientes
 * comprueban que no cambia nada.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Simulación para pruebas manuales (base de pruebas)', () => {
  import.meta.jest.setTimeout(180_000);
  let prisma: PrismaService;
  let servicios: ServiciosSimulacion;
  let parametros: ParametrosSimulacion;
  let carpeta: string;

  const conteos = async (nombre: string) => {
    const c = await prisma.convocatoria.findFirstOrThrow({ where: { nombre }, select: { id: true, estado: true } });
    const por = (estado: string) => prisma.postulacion.count({ where: { convocatoriaId: c.id, estado: estado as never } });
    return {
      estado: c.estado,
      postulaciones: await prisma.postulacion.count({ where: { convocatoriaId: c.id } }),
      porEstado: { borrador: await por('borrador'), recibida: await por('recibida'), en_revision: await por('en_revision'), pendiente_correccion: await por('pendiente_correccion'), validada: await por('validada'), admitida: await por('admitida'), lista_espera: await por('lista_espera'), no_admitida: await por('no_admitida') },
      matriculas: await prisma.matricula.count({ where: { convocatoriaId: c.id } }),
      ofertas: await prisma.ofertaVacante.count({ where: { convocatoriaId: c.id, estado: 'pendiente' } }),
      actividades: await prisma.actividad.count({ where: { asignatura: { curso: { convocatoriaId: c.id } } } }),
      evaluaciones: await prisma.evaluacion.count({ where: { asignatura: { curso: { convocatoriaId: c.id } } } }),
      solicitudes: await prisma.solicitudPlazo.count({ where: { estado: 'pendiente', actividad: { asignatura: { curso: { convocatoriaId: c.id } } } } }),
      conRiesgo: await prisma.matricula.count({ where: { convocatoriaId: c.id, riesgoActualId: { not: null } } }),
    };
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'simulacion-'));
    const config = {
      get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : k === 'CLAMAV_HOST' ? process.env.CLAMAV_HOST : k === 'CLAMAV_PORT' ? process.env.CLAMAV_PORT : undefined),
    } as unknown as ConfigService;
    servicios = crearServiciosSimulacion(prisma, config);
    const id = async (codigo: string) => (await prisma.programa.findUniqueOrThrow({ where: { codigo }, select: { id: true } })).id;
    const periodo = await prisma.periodoAcademico.findUniqueOrThrow({ where: { codigo: '2026-II' }, select: { id: true } });
    const admin = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    parametros = {
      programas: { MIS: await id('MIS'), MGP: await id('MGP') },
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
      contrasenaHash: null,
      zona: 'America/Guayaquil',
    };
  });

  afterAll(async () => {
    if (carpeta) await rm(carpeta, { recursive: true, force: true });
    if (prisma) await prisma.$disconnect();
  });

  // Las convocatorias no se pueden borrar (auditoría inalterable): en una base de pruebas donde ya existe la simulación, esta prueba
  // comprueba la idempotencia y los conteos; la creación de verdad solo ocurre en la primera ejecución sobre una base recién sembrada.
  it('crea las tres convocatorias con sus estados y volver a ejecutarla no cambia nada', async () => {
    await prepararSimulacion(servicios, parametros);

    const abierta = await conteos(NOMBRE_ABIERTA);
    expect(abierta.estado).toBe('abierta');
    expect(abierta.postulaciones).toBe(11);
    expect(abierta.porEstado).toMatchObject({ borrador: 2, recibida: 2, en_revision: 2, pendiente_correccion: 2, validada: 2, no_admitida: 1 });

    const admision = await conteos(NOMBRE_ADMISION);
    expect(admision.estado).toBe('preparacion');
    expect(admision.porEstado).toMatchObject({ admitida: 4, lista_espera: 3, no_admitida: 1, validada: 1 });
    expect(admision.ofertas).toBe(1);

    const curso = await conteos(NOMBRE_CURSO);
    expect(curso.estado).toBe('en_curso');
    expect(curso.matriculas).toBe(8);
    expect(curso.conRiesgo).toBe(8);
    expect(curso.actividades).toBe(6);
    expect(curso.evaluaciones).toBe(1);
    expect(curso.solicitudes).toBe(1);

    const isabella = await prisma.postulacion.findFirstOrThrow({ where: { convocatoria: { nombre: NOMBRE_ABIERTA }, postulante: { correo: parametros.cuentas.isabella } }, select: { estado: true, motivoCorreccion: true } });
    expect(isabella.estado).toBe('pendiente_correccion');
    expect(isabella.motivoCorreccion).toBeTruthy();

    const otra = await prepararSimulacion(servicios, parametros);
    expect(otra.creado).toEqual({ abierta: false, admision: false, curso: false });
    expect({ abierta: await conteos(NOMBRE_ABIERTA), admision: await conteos(NOMBRE_ADMISION), curso: await conteos(NOMBRE_CURSO) }).toEqual({ abierta, admision, curso });
  });
});
