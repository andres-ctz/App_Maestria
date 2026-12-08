import { randomBytes, randomInt } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { PrismaService } from '../prisma/prisma.service.js';
import { crearServicios, prepararEscenarioDemo, type ParametrosEscenario, type ServiciosEscenario } from './escenario-demo.logica.js';

/**
 * `pnpm escenario-demo` contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- escenario-demo.integracion
 * Ejecuta el escenario con una facultad, un programa, un período, una tutora y unas cuentas propias (con sufijo aleatorio, para no chocar con la
 * demostración real) y lo borra al terminar con la limpieza de pruebas. La auditoría es inalterable y permanece.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Escenario de demostración (base local)', () => {
  import.meta.jest.setTimeout(120_000);
  let prisma: PrismaService;
  let servicios: ServiciosEscenario;
  let carpeta: string;
  let parametros: ParametrosEscenario;
  const sufijo = randomBytes(4).toString('hex');
  const base: { facultadId?: string; programaId?: string; periodoId?: string; tutorId?: string } = {};
  const alias = ['camila.andrade', 'sebastian.loor', 'gabriela.tipan', 'mateo.zambrano', 'paola.cedeno', 'luis.arevalo'];
  const correoDe = (a: string) => `${a}.${sufijo}@correo.example`;
  const etiqueta = `(prueba ${sufijo})`;

  beforeAll(async () => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'escenario-demo-'));
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : undefined) } as unknown as ConfigService;
    servicios = crearServicios(prisma, config);
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    const facultad = await prisma.facultad.create({ data: { codigo: `ZE${sufijo}`, nombre: 'Facultad de integración (escenario demo)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZE${sufijo}`, nombre: 'Programa de integración (escenario demo)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZE${sufijo}`, nombre: 'Período de integración (escenario demo)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    base.periodoId = periodo.id;
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
    const tutor = await prisma.usuario.upsert({
      where: { correo: 'tutora.pruebas-escenario@posgrado.example' },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: '9900009590',
        nombres: 'Tutora',
        apellidos: 'Pruebas de escenario',
        correo: 'tutora.pruebas-escenario@posgrado.example',
        telefono: '+593990000096',
        roles: { create: [{ rol: 'tutor' }] },
      },
      update: { estado: 'activo' },
      select: { id: true },
    });
    base.tutorId = tutor.id;
    parametros = {
      programaId: programa.id,
      periodoId: periodo.id,
      admin: { id: raiz.id, direccionIp: '::1' },
      tutorCorreo: 'tutora.pruebas-escenario@posgrado.example',
      contrasenaHash: null,
      etiqueta,
      // 99 + 8 dígitos al azar: las cuentas de la prueba no chocan con las de la demostración real (9900000101…).
      cedulaBase: 9_900_000_000 + randomInt(10_000_000, 99_999_000),
      correo: correoDe,
    };
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      const convocatoriasIds = base.programaId ? (await prisma.convocatoria.findMany({ where: { programaId: base.programaId }, select: { id: true } })).map((c) => c.id) : [];
      const cursosIds = (await prisma.curso.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true } })).map((c) => c.id);
      const asignaturasIds = (await prisma.asignatura.findMany({ where: { cursoId: { in: cursosIds } }, select: { id: true } })).map((a) => a.id);
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true, postulacionId: true } });
      const matIds = mats.map((m) => m.id);
      const postulacionesIds = mats.map((m) => m.postulacionId);
      const planesIds = (await prisma.planCalificacion.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((p) => p.id);
      const ponderacionesIds = (await prisma.ponderacion.findMany({ where: { planId: { in: planesIds } }, select: { id: true } })).map((p) => p.id);
      const actividadesIds = (await prisma.actividad.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((a) => a.id);
      const intentosIds = (await prisma.intentoEntrega.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const calificacionesIds = (await prisma.calificacion.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const plantillas = (await prisma.plantillaCalificacion.findMany({ where: { nombre: { contains: etiqueta } }, select: { id: true } })).map((x) => x.id);
      const paso = async (accion: () => Promise<unknown>) => {
        try {
          await accion();
        } catch (error) {
          console.warn('Limpieza de escenario-demo.integracion:', error instanceof Error ? error.message : error);
        }
      };
      // Avisos de las matrículas, de las postulaciones y de lo que el escenario publicó (eventos, avisos y envíos).
      await paso(async () => {
        await prisma.$executeRaw`DELETE FROM envios_notificacion WHERE notificacion_id IN (SELECT id FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'matriculaId' = ANY(${matIds}::text[]) OR datos->>'postulacionId' = ANY(${postulacionesIds}::text[])))`;
        await prisma.$executeRaw`DELETE FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'matriculaId' = ANY(${matIds}::text[]) OR datos->>'postulacionId' = ANY(${postulacionesIds}::text[]))`;
        await prisma.$executeRaw`DELETE FROM eventos_notificacion WHERE datos->>'matriculaId' = ANY(${matIds}::text[]) OR datos->>'postulacionId' = ANY(${postulacionesIds}::text[])`;
      });
      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.resultadoCierre.deleteMany({ where: { cierre: { asignaturaId: { in: asignaturasIds } } } });
          await tx.cierreCalificacion.deleteMany({ where: { asignaturaId: { in: asignaturasIds } } });
          await tx.versionPonderacion.deleteMany({ where: { ponderacionId: { in: ponderacionesIds } } });
          await tx.ponderacion.deleteMany({ where: { id: { in: ponderacionesIds } } });
          await tx.categoriaPlan.deleteMany({ where: { planId: { in: planesIds } } });
          await tx.planCalificacion.deleteMany({ where: { id: { in: planesIds } } });
          await tx.integranteCalificacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.versionCalificacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.calificacion.deleteMany({ where: { id: { in: calificacionesIds } } });
          await tx.integranteIntento.deleteMany({ where: { intentoId: { in: intentosIds } } });
          await tx.intentoEntrega.deleteMany({ where: { id: { in: intentosIds } } });
          await tx.entrega.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.versionActividad.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.actividad.deleteMany({ where: { id: { in: actividadesIds } } });
          await tx.evaluacionRiesgo.deleteMany({ where: { matriculaId: { in: matIds } } });
        }),
      );
      await paso(() => prisma.plantillaCalificacion.deleteMany({ where: { id: { in: plantillas } } }));
      await paso(() => prisma.asignacionTutor.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: matIds } } }));
      await paso(() => prisma.matricula.deleteMany({ where: { id: { in: matIds } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { id: { in: mats.map((m) => m.comprobanteId) } } }));
      await paso(() => prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: convocatoriasIds } } }));
      await paso(() => prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: postulacionesIds } } }));
      await paso(() => prisma.postulacion.updateMany({ where: { id: { in: postulacionesIds } }, data: { estado: 'borrador' } }));
      await paso(() => prisma.postulacion.deleteMany({ where: { id: { in: postulacionesIds } } }));
      await paso(() => prisma.asignatura.deleteMany({ where: { id: { in: asignaturasIds } } }));
      await paso(() => prisma.curso.deleteMany({ where: { id: { in: cursosIds } } }));
      await paso(() => prisma.convocatoria.deleteMany({ where: { id: { in: convocatoriasIds } } }));
      await paso(() => prisma.usuario.updateMany({ where: { correo: { in: [...alias.map(correoDe), 'tutora.pruebas-escenario@posgrado.example'] } }, data: { estado: 'inactivo' } }));
      await paso(() => prisma.programaPeriodo.deleteMany({ where: { programaId: base.programaId } }));
      if (base.periodoId) await paso(() => prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } }));
      await paso(() => prisma.programa.deleteMany({ where: { id: base.programaId } }));
      if (base.facultadId) await paso(() => prisma.facultad.deleteMany({ where: { id: base.facultadId } }));
      const restos = {
        convocatorias: await prisma.convocatoria.count({ where: { id: { in: convocatoriasIds } } }),
        matriculas: await prisma.matricula.count({ where: { id: { in: matIds } } }),
        cierres: await prisma.cierreCalificacion.count({ where: { asignaturaId: { in: asignaturasIds } } }),
        actividades: await prisma.actividad.count({ where: { id: { in: actividadesIds } } }),
        evaluacionesRiesgo: await prisma.evaluacionRiesgo.count({ where: { matriculaId: { in: matIds } } }),
        programas: base.programaId ? await prisma.programa.count({ where: { id: base.programaId } }) : 0,
      };
      if (Object.values(restos).some((n) => n > 0)) throw new Error(`La limpieza dejó datos de prueba: ${JSON.stringify(restos)}`);
    } finally {
      if (carpeta) await rm(carpeta, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  });

  it('crea el escenario con los promedios y niveles esperados, y repetirlo no duplica nada', async () => {
    const r = await prepararEscenarioDemo(servicios, parametros);
    expect(r.creado).toEqual({ cursoA: true, cursoB: true });
    expect(r.filas.map((f) => [f.nombre.split(' ')[0], f.obtenido])).toEqual([
      ['Camila', 'Promedio 84,33 · Aprobado'],
      ['Sebastián', 'Promedio 77,33 · No aprobado'],
      ['Gabriela', 'Riesgo Bajo'],
      ['Mateo', 'Riesgo Medio'],
      ['Paola', 'Riesgo Alto'],
      ['Luis', 'Riesgo Bajo (pocos datos)'],
    ]);
    expect(r.filas.every((f) => f.coincide)).toBe(true);

    // Curso A: finalizado, matrículas finalizadas, 3 cierres publicados y reporte final para ambas estudiantes; el curso B aún no tiene reporte.
    const a = await prisma.convocatoria.findFirstOrThrow({ where: { programaId: base.programaId, nombre: { startsWith: 'Demostración · curso finalizado' } }, select: { estado: true, matriculas: { select: { id: true, estado: true, estudianteId: true } }, curso: { select: { asignaturas: { select: { id: true } } } } } });
    expect(a.estado).toBe('cerrada');
    expect(a.matriculas.map((m) => m.estado)).toEqual(['finalizada', 'finalizada']);
    expect(await prisma.cierreCalificacion.count({ where: { asignaturaId: { in: a.curso!.asignaturas.map((x) => x.id) }, estado: 'publicado' } })).toBe(3);
    for (const m of a.matriculas) {
      const pdf = await servicios.mis.reporteFinal(m.estudianteId, m.id);
      expect(pdf.contenido.subarray(0, 4).toString()).toBe('%PDF');
    }
    const b = await prisma.convocatoria.findFirstOrThrow({ where: { programaId: base.programaId, nombre: { startsWith: 'Demostración · riesgo en curso' } }, select: { estado: true, matriculas: { select: { id: true, estudianteId: true } } } });
    expect(b.estado).toBe('en_curso');
    await expect(servicios.mis.reporteFinal(b.matriculas[0]!.estudianteId, b.matriculas[0]!.id)).rejects.toBeInstanceOf(ConflictException);

    const antes = { convocatorias: await prisma.convocatoria.count({ where: { programaId: base.programaId } }), matriculas: await prisma.matricula.count({ where: { convocatoria: { programaId: base.programaId } } }), riesgo: await prisma.evaluacionRiesgo.count({ where: { matricula: { convocatoria: { programaId: base.programaId } } } }) };
    const otra = await prepararEscenarioDemo(servicios, parametros);
    expect(otra.creado).toEqual({ cursoA: false, cursoB: false });
    expect(otra.filas.every((f) => f.coincide)).toBe(true);
    expect({ convocatorias: await prisma.convocatoria.count({ where: { programaId: base.programaId } }), matriculas: await prisma.matricula.count({ where: { convocatoria: { programaId: base.programaId } } }), riesgo: await prisma.evaluacionRiesgo.count({ where: { matricula: { convocatoria: { programaId: base.programaId } } } }) }).toEqual(antes);
    expect(antes.convocatorias).toBe(2);
    expect(antes.matriculas).toBe(6);
  });
});
