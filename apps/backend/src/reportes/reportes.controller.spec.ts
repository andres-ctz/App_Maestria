import { Module, UnauthorizedException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AuthService } from '../auth/auth.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CalculoCalificacionesService } from '../calificaciones/calculo.service.js';
import { EstadisticasEvaluacionService } from '../evaluaciones/estadisticas.service.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { IndicadoresService } from '../seguimiento/indicadores.service.js';
import { PENDIENTE_COORDINACION_CALIFICACIONES, PENDIENTE_PROMEDIO_FINAL, PENDIENTE_RIESGO, TIPOS_REPORTE } from './definiciones.js';
import { ReportesController, TutorReportesController } from './reportes.controller.js';
import { ReportesService } from './reportes.service.js';

const jest = import.meta.jest;

const usuarios: Record<string, { id: string; roles: string[] }> = {
  alumno: { id: 'u-alumno', roles: ['postulante'] },
  tutor: { id: 'u-tutor', roles: ['tutor'] },
  coord: { id: 'u-coord', roles: ['coordinador'] },
  admin: { id: 'u-admin', roles: ['administrador'] },
  // Administración con rol de coordinación: el alcance es global (como en el resto de módulos).
  adminCoord: { id: 'u-adminc', roles: ['administrador', 'coordinador'] },
};

describe('controladores de reportes (HTTP real, sin base de datos)', () => {
  let app: INestApplication;
  const prisma = {
    programa: { findUnique: jest.fn(async ({ where }: { where: { id: string } }) => (where.id === 'prog-a' || where.id === 'prog-b' ? { id: where.id } : null)), findMany: jest.fn(async () => [{ id: 'prog-a', codigo: 'A1', nombre: 'Programa A' }]), count: jest.fn(async () => 0) },
    convocatoria: { findUnique: jest.fn(async ({ where }: { where: { id: string } }) => (where.id === 'conv-b' ? { programaId: 'prog-b' } : null)), count: jest.fn(async () => 0), findMany: jest.fn(async () => []), groupBy: jest.fn(async () => []) },
    matricula: { count: jest.fn(async () => 0), findMany: jest.fn(async () => []), groupBy: jest.fn(async () => []) },
    postulacion: { count: jest.fn(async () => 0), findMany: jest.fn(async () => []), groupBy: jest.fn(async () => []) },
    asignacionCupo: { groupBy: jest.fn(async () => []) },
    ofertaVacante: { groupBy: jest.fn(async () => []) },
    // Tutor de la prueba: curso completo `curso-t` y la asignatura `asig-s` de `curso-s` (programa prog-a).
    asignacionTutor: { findMany: jest.fn(async ({ select }: { select: { tutor?: unknown } }) => (select.tutor ? [] : [{ cursoId: 'curso-t', asignaturaId: null }, { cursoId: 'curso-s', asignaturaId: 'asig-s' }])), count: jest.fn(async () => 0), groupBy: jest.fn(async () => []) },
    curso: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => (where.id === 'curso-b' ? { convocatoria: { programaId: 'prog-b' } } : where.id === 'curso-t' ? { convocatoria: { programaId: 'prog-a' } } : null)),
      findMany: jest.fn(async ({ select }: { select: { nombre?: unknown } }) => (select.nombre ? [] : [{ convocatoriaId: 'conv-t', convocatoria: { programaId: 'prog-a' } }])),
      count: jest.fn(async () => 0),
    },
    asignatura: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        where.id === 'asig-s' ? { cursoId: 'curso-s', curso: { convocatoria: { programaId: 'prog-a' } } } : where.id === 'asig-x' ? { cursoId: 'curso-x', curso: { convocatoria: { programaId: 'prog-b' } } } : where.id === 'asig-t' ? { cursoId: 'curso-t', curso: { convocatoria: { programaId: 'prog-a' } } } : null,
      ),
      findMany: jest.fn(async () => []),
    },
    actividad: { count: jest.fn(async () => 0), findMany: jest.fn(async () => []) },
    evaluacion: { count: jest.fn(async () => 0), findMany: jest.fn(async () => []) },
  };
  const calculo = { ver: jest.fn() };
  const indicadores = { deMatriculas: jest.fn(async () => new Map()) };
  const estadisticas = { deEvaluacion: jest.fn() };
  const programas = { programasDeCoordinador: jest.fn(async () => ['prog-a']) };

  beforeAll(async () => {
    @Module({
      controllers: [ReportesController, TutorReportesController],
      providers: [
        RolesGuard,
        ReportesService,
        {
          provide: AuthService,
          useValue: {
            validarSesion: async (token?: string) => {
              if (!token || !usuarios[token]) throw new UnauthorizedException();
              return { sesionId: 's', usuario: usuarios[token] };
            },
          },
        },
        { provide: PrismaService, useValue: prisma },
        { provide: CalculoCalificacionesService, useValue: calculo },
        { provide: IndicadoresService, useValue: indicadores },
        { provide: EstadisticasEvaluacionService, useValue: estadisticas },
        { provide: ProgramasService, useValue: programas },
      ],
    })
    class ModuloDePrueba {}
    app = await NestFactory.create(ModuloDePrueba, { logger: ['error'], abortOnError: false });
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => jest.clearAllMocks());
  const como = (rol: keyof typeof usuarios) => ({ Cookie: `am_sesion=${rol}` });
  const http = () => request(app.getHttpServer());

  it('sin sesión: 401 en todas las rutas', async () => {
    for (const ruta of ['/reportes', '/reportes/matriculas', '/tutor/reportes', '/tutor/reportes/cursos']) {
      expect([ruta, (await http().get(ruta)).status]).toEqual([ruta, 401]);
    }
  });

  it('un postulante no entra ni en /reportes ni en /tutor/reportes (403)', async () => {
    for (const ruta of ['/reportes', '/reportes/matriculas', '/tutor/reportes', '/tutor/reportes/cursos']) {
      expect([ruta, (await http().get(ruta).set(como('alumno'))).status]).toEqual([ruta, 403]);
    }
    expect(prisma.matricula.count).not.toHaveBeenCalled();
  });

  it('el tutor no entra en /reportes (403) y la administración y la coordinación no entran en /tutor/reportes', async () => {
    expect((await http().get('/reportes').set(como('tutor'))).status).toBe(403);
    expect((await http().get('/reportes/matriculas').set(como('tutor'))).status).toBe(403);
    expect((await http().get('/tutor/reportes').set(como('admin'))).status).toBe(403);
    expect((await http().get('/tutor/reportes/cursos').set(como('coord'))).status).toBe(403);
  });

  it('un reporte inexistente es 404 y un reporte de gestión no se sirve al tutor por su ruta (403)', async () => {
    expect((await http().get('/reportes/inventado').set(como('admin'))).status).toBe(404);
    expect((await http().get('/reportes/constructor').set(como('admin'))).status).toBe(404);
    expect((await http().get('/tutor/reportes/inventado').set(como('tutor'))).status).toBe(404);
    for (const tipo of ['programas', 'convocatorias', 'postulaciones', 'documentos-pendientes', 'admisiones', 'listas-espera', 'matriculas']) {
      expect([tipo, (await http().get(`/tutor/reportes/${tipo}`).set(como('tutor'))).status]).toEqual([tipo, 403]);
    }
  });

  it('el catálogo de la gestión lista los 15 reportes con columnas, filtros y sin datos de otros ámbitos', async () => {
    const r = await http().get('/reportes').set(como('admin'));
    expect(r.status).toBe(200);
    expect(r.body.reportes.map((x: { tipo: string }) => x.tipo)).toEqual([...TIPOS_REPORTE]);
    const post = r.body.reportes.find((x: { tipo: string }) => x.tipo === 'postulaciones');
    expect(post).toMatchObject({ disponible: true, incluyeIdentificacion: true, grupo: 'admision', pendientes: [] });
    expect(post.filtros.find((x: { clave: string }) => x.clave === 'estado').opciones.map((o: { valor: string }) => o.valor)).not.toContain('borrador');
    const cal = r.body.reportes.find((x: { tipo: string }) => x.tipo === 'calificaciones');
    expect(cal).toMatchObject({ disponible: true, pendientes: [PENDIENTE_PROMEDIO_FINAL] });
    expect(r.body.reportes.find((x: { tipo: string }) => x.tipo === 'riesgos')).toMatchObject({ exportable: false, columnas: [], pendientes: [PENDIENTE_RIESGO] });
  });

  it('D-354: el coordinador ve el catálogo, pero calificaciones aparece no disponible con su motivo y sin columnas', async () => {
    const coord = await http().get('/reportes').set(como('coord'));
    expect(coord.status).toBe(200);
    expect(coord.body.reportes).toHaveLength(15);
    const cal = coord.body.reportes.find((x: { tipo: string }) => x.tipo === 'calificaciones');
    expect(cal).toMatchObject({ disponible: false, motivoNoDisponible: PENDIENTE_COORDINACION_CALIFICACIONES, columnas: [], filtros: [], exportable: false, pendientes: [] });
    for (const x of coord.body.reportes.filter((y: { tipo: string }) => y.tipo !== 'calificaciones')) expect([x.tipo, x.disponible]).toEqual([x.tipo, true]);
    const r = await http().get('/reportes/calificaciones').set(como('coord'));
    expect(r.status).toBe(403);
    expect(r.body.mensaje).toBe(PENDIENTE_COORDINACION_CALIFICACIONES);
    expect(prisma.asignatura.findMany).not.toHaveBeenCalled();
    expect((await http().get('/reportes/calificaciones').set(como('adminCoord'))).status).toBe(200);
  });

  it('D-356: el catálogo del tutor solo trae los reportes académicos y de seguimiento, sin identificación ni conteo de tutores', async () => {
    const r = await http().get('/tutor/reportes').set(como('tutor'));
    expect(r.status).toBe(200);
    expect(r.body.reportes.map((x: { tipo: string }) => x.tipo)).toEqual(['cursos', 'estudiantes', 'actividades', 'evaluaciones', 'calificaciones', 'seguimiento', 'riesgos', 'tutores']);
    expect(JSON.stringify(r.body)).not.toContain('identificacion');
    const cursos = r.body.reportes.find((x: { tipo: string }) => x.tipo === 'cursos');
    expect(cursos.columnas.map((c: { clave: string }) => c.clave)).not.toContain('tutores');
    expect(r.body.reportes.every((x: { disponible: boolean }) => x.disponible)).toBe(true);
  });

  it('el reporte de riesgos es solo un aviso para los tres ámbitos: sin filas, con el pendiente (§23)', async () => {
    for (const [ruta, rol] of [['/reportes/riesgos', 'admin'], ['/reportes/riesgos', 'coord'], ['/tutor/reportes/riesgos', 'tutor']] as const) {
      const r = await http().get(ruta).set(como(rol));
      expect([ruta, rol, r.status]).toEqual([ruta, rol, 200]);
      expect(r.body).toMatchObject({ reporte: 'riesgos', columnas: [], filas: [], total: 0, pendientes: [PENDIENTE_RIESGO], exportable: false });
    }
  });

  it('valida la consulta: filtros desconocidos, no declarados por el reporte, fechas y paginación (400)', async () => {
    const malas = [
      '/reportes/matriculas?inventado=1',
      '/reportes/matriculas?programaId=a%20b',
      '/reportes/matriculas?estado=borrador',
      '/reportes/matriculas?desde=05/12/2026',
      '/reportes/matriculas?desde=2026-12-06&hasta=2026-12-05',
      '/reportes/matriculas?desde=2026-02-31',
      '/reportes/matriculas?tamano=101',
      '/reportes/matriculas?tamano=0',
      '/reportes/matriculas?pagina=0',
      '/reportes/matriculas?pagina=abc',
      '/reportes/programas?convocatoriaId=x',
      '/reportes/listas-espera?estado=recibida',
      '/reportes/postulaciones?estado=borrador',
    ];
    for (const ruta of malas) expect([ruta, (await http().get(ruta).set(como('admin'))).status]).toEqual([ruta, 400]);
    expect(prisma.matricula.count).not.toHaveBeenCalled();
  });

  it('el coordinador: un programa o una convocatoria ajenos son 404; el administrador sí los ve', async () => {
    expect((await http().get('/reportes/matriculas?programaId=prog-b').set(como('coord'))).status).toBe(404);
    expect((await http().get('/reportes/matriculas?convocatoriaId=conv-b').set(como('coord'))).status).toBe(404);
    expect((await http().get('/reportes/postulaciones?programaId=no-existe').set(como('coord'))).status).toBe(404);
    expect(prisma.matricula.count).not.toHaveBeenCalled();
    expect((await http().get('/reportes/matriculas?programaId=prog-b').set(como('admin'))).status).toBe(200);
    expect((await http().get('/reportes/matriculas?programaId=no-existe').set(como('admin'))).status).toBe(404);
  });

  it('el coordinador consulta solo con sus programas; administración con rol de coordinación es global', async () => {
    const r = await http().get('/reportes/matriculas?pagina=2&tamano=10').set(como('coord'));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ reporte: 'matriculas', total: 0, pagina: 2, tamano: 10, filas: [], pendientes: [], alcance: { tipo: 'programas', programas: [{ id: 'prog-a', codigo: 'A1' }] } });
    const donde = (prisma.matricula.count.mock.calls[0] as unknown as [{ where: unknown }])[0].where;
    expect(JSON.stringify(donde)).toContain('prog-a');
    const g = await http().get('/reportes/matriculas').set(como('adminCoord'));
    expect(g.body.alcance).toEqual({ tipo: 'institucional' });
    expect(programas.programasDeCoordinador).toHaveBeenCalledTimes(1);
    expect(JSON.stringify((prisma.matricula.count.mock.calls[1] as unknown as [{ where: unknown }])[0].where)).not.toContain('programaId');
    expect(g.body.generadoEn.texto).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    expect(g.body.tamano).toBe(50);
  });

  it('D-356: el tutor con un curso, asignatura, programa o convocatoria que no son suyos recibe 404 y nunca filas', async () => {
    const ajenas = [
      '/tutor/reportes/estudiantes?cursoId=curso-b',
      '/tutor/reportes/seguimiento?cursoId=inventado',
      '/tutor/reportes/actividades?asignaturaId=asig-x',
      '/tutor/reportes/evaluaciones?asignaturaId=no-existe',
      '/tutor/reportes/calificaciones?cursoId=curso-t&asignaturaId=asig-s',
      '/tutor/reportes/cursos?programaId=prog-b',
      '/tutor/reportes/estudiantes?convocatoriaId=conv-b',
    ];
    for (const ruta of ajenas) expect([ruta, (await http().get(ruta).set(como('tutor'))).status]).toEqual([ruta, 404]);
    expect(prisma.matricula.count).not.toHaveBeenCalled();
    expect(prisma.actividad.count).not.toHaveBeenCalled();
    // Lo suyo sí: el curso completo, una asignatura suelta y su programa.
    for (const ruta of ['/tutor/reportes/estudiantes?cursoId=curso-t', '/tutor/reportes/actividades?asignaturaId=asig-t', '/tutor/reportes/cursos?programaId=prog-a']) {
      expect([ruta, (await http().get(ruta).set(como('tutor'))).status]).toEqual([ruta, 200]);
    }
  });

  it('D-356: las consultas del tutor se limitan a sus cursos y asignaturas; en tutores, solo sus asignaciones', async () => {
    const dondeDe = (mock: { mock: { calls: unknown[][] } }) => JSON.stringify((mock.mock.calls.at(-1) as [{ where: unknown }])[0].where);
    await http().get('/tutor/reportes/cursos').set(como('tutor'));
    expect(dondeDe(prisma.curso.count)).toContain('curso-t');
    await http().get('/tutor/reportes/actividades').set(como('tutor'));
    const actividades = dondeDe(prisma.actividad.count);
    expect(actividades).toContain('asig-s');
    expect(actividades).toContain('curso-t');
    await http().get('/tutor/reportes/tutores').set(como('tutor'));
    expect(dondeDe(prisma.asignacionTutor.count)).toContain('u-tutor');
    // Mientras tanto, la gestión no recibe ningún límite de tutor.
    await http().get('/reportes/tutores').set(como('admin'));
    expect(dondeDe(prisma.asignacionTutor.count)).not.toContain('u-tutor');
  });

  it('el coordinador: un curso o una asignatura de otro programa son 404; el alcance de programas llega a la consulta', async () => {
    expect((await http().get('/reportes/estudiantes?cursoId=curso-b').set(como('coord'))).status).toBe(404);
    expect((await http().get('/reportes/actividades?asignaturaId=asig-x').set(como('coord'))).status).toBe(404);
    expect((await http().get('/reportes/estudiantes?cursoId=curso-b').set(como('admin'))).status).toBe(200);
    await http().get('/reportes/cursos').set(como('coord'));
    expect(JSON.stringify((prisma.curso.count.mock.calls.at(-1) as unknown as [{ where: unknown }])[0].where)).toContain('prog-a');
  });

  it('los filtros de cada reporte nuevo se validan contra su definición (400)', async () => {
    for (const ruta of ['/reportes/cursos?cursoId=x', '/reportes/estudiantes?estado=vigente', '/reportes/actividades?estado=cerrada', '/reportes/calificaciones?estado=otra', '/reportes/tutores?estado=vigente', '/reportes/riesgos?programaId=prog-a', '/reportes/seguimiento?convocatoriaId=x']) {
      expect([ruta, (await http().get(ruta).set(como('admin'))).status]).toEqual([ruta, 400]);
    }
  });
});
