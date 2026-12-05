import { existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ForbiddenException, Global, Module, NotFoundException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory, Reflector } from '@nestjs/core';
import { MulterModule } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AuthService } from '../auth/auth.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { ActividadesService } from './actividades.service.js';
import { GestionActividadesController, MisActividadesController, TutorActividadesController } from './actividades.controller.js';
import { CalificacionesService } from './calificaciones.service.js';
import { EntregasService } from './entregas.service.js';
import { GestionPlazosController, TutorPlazosController } from './plazos.controller.js';
import { PlazosService } from './plazos.service.js';
import { GuardiaEnvioIntento, GuardiaSubidaAdjunto, GuardiaSubidaRetroalimentacion, LimpiarTemporales, MensajeTamano, opcionesMulter } from './subida.js';

const jest = import.meta.jest;

const usuarios: Record<string, { id: string; roles: string[] }> = {
  alumno: { id: 'u-alumno', roles: ['postulante'] },
  tutor: { id: 'u-tutor', roles: ['tutor'] },
  coord: { id: 'u-coord', roles: ['coordinador'] },
  admin: { id: 'u-admin', roles: ['administrador'] },
};

const directorioTemporal = () => join(tmpdir(), 'app-maestria-subidas');
const archivosTemporales = () => (existsSync(directorioTemporal()) ? readdirSync(directorioTemporal()).length : 0);

describe('controladores de actividades (HTTP real con servicios simulados)', () => {
  let app: INestApplication;
  const entregas = {
    comprobarEnvioPrevio: jest.fn(),
    enviarIntento: jest.fn(),
    misActividades: jest.fn(async () => ({ cursos: [] })),
  };
  const actividades = { comprobarGestionPrevia: jest.fn(), agregarAdjunto: jest.fn(), indiceDeTutor: jest.fn(async () => ({ cursos: [] })) };
  const calificaciones = {
    calificar: jest.fn(async () => ({})),
    penalizar: jest.fn(async () => ({})),
    ajustar: jest.fn(async () => ({})),
    comprobarCalificacionPrevia: jest.fn(),
    agregarArchivo: jest.fn(async () => ({})),
    porRevisar: jest.fn(async () => ({ entregas: [] })),
  };
  const plazos = {
    deActividad: jest.fn(async () => ({})),
    listar: jest.fn(async () => ({ solicitudes: [] })),
    solicitar: jest.fn(async () => ({})),
    cancelar: jest.fn(async () => ({})),
    aprobar: jest.fn(async () => ({})),
    rechazar: jest.fn(async () => ({})),
    conceder: jest.fn(async () => ({})),
  };

  beforeAll(async () => {
    @Global()
    @Module({ providers: [{ provide: ConfigService, useValue: { get: (k: string) => (k === 'ARCHIVO_TAMANO_MAXIMO_MB' ? 1 : undefined) } }], exports: [ConfigService] })
    class ConfigDePrueba {}

    @Module({
      imports: [ConfigDePrueba, MulterModule.registerAsync({ inject: [ConfigService], useFactory: (c: ConfigService) => opcionesMulter(c) })],
      controllers: [TutorActividadesController, MisActividadesController, GestionActividadesController, TutorPlazosController, GestionPlazosController],
      providers: [
        RolesGuard,
        GuardiaEnvioIntento,
        GuardiaSubidaAdjunto,
        GuardiaSubidaRetroalimentacion,
        MensajeTamano,
        LimpiarTemporales,
        { provide: AuthService, useValue: { validarSesion: async (token: string) => ({ sesionId: 's', usuario: usuarios[token] }) } },
        { provide: ActividadesService, useValue: actividades },
        { provide: EntregasService, useValue: entregas },
        { provide: CalificacionesService, useValue: calificaciones },
        { provide: PlazosService, useValue: plazos },
        { provide: ProgramasService, useValue: { programasDeCoordinador: async () => [] } },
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

  beforeEach(() => {
    jest.clearAllMocks();
    entregas.comprobarEnvioPrevio.mockResolvedValue({ convocatoriaId: 'c', matriculaId: 'm' });
    entregas.enviarIntento.mockResolvedValue({ intento: {}, actividad: {} });
    actividades.comprobarGestionPrevia.mockResolvedValue(undefined);
    calificaciones.comprobarCalificacionPrevia.mockResolvedValue(undefined);
  });

  const como = (rol: keyof typeof usuarios) => ({ Cookie: `am_sesion=${rol}` });

  it('un postulante no entra en ninguna ruta de tutor (403) y un tutor no entra en las del estudiante', async () => {
    const http = request(app.getHttpServer());
    for (const ruta of ['/tutor/actividades', '/tutor/asignaturas/a/actividades', '/tutor/actividades/x', '/tutor/entregas/x', '/tutor/intentos/i/archivos/a', '/tutor/actividades/x/entregas']) {
      const r = await http.get(ruta).set(como('alumno'));
      expect([ruta, r.status]).toEqual([ruta, 403]);
    }
    expect((await http.post('/tutor/actividades/x/publicar').set(como('alumno'))).status).toBe(403);
    expect((await http.post('/tutor/actividades/x/adjuntos').set(como('alumno')).attach('archivo', Buffer.from('%PDF-1.4'), 'a.pdf')).status).toBe(403);
    expect((await http.get('/mi-curso/actividades').set(como('tutor'))).status).toBe(403);
    expect((await http.get('/cursos/c/actividades').set(como('tutor'))).status).toBe(403);
    expect(actividades.indiceDeTutor).not.toHaveBeenCalled();
    expect(actividades.comprobarGestionPrevia).not.toHaveBeenCalled(); // la guardia de la subida va después de los roles
    expect(new ForbiddenException().getStatus()).toBe(403);
  });

  it('un sexto archivo se rechaza con 400, sin llamar al servicio y sin dejar temporales', async () => {
    const antes = archivosTemporales();
    let r = request(app.getHttpServer()).post('/mi-curso/actividades/act1/intentos').set(como('alumno')).field('intentosVistos', '0');
    for (let i = 0; i < 6; i += 1) r = r.attach('archivos', Buffer.from(`%PDF-1.4 ${i}`), `a${i}.pdf`);
    const res = await r;
    expect(res.status).toBe(400);
    expect(entregas.enviarIntento).not.toHaveBeenCalled();
    expect(archivosTemporales()).toBe(antes);
  });

  it('el instante de recepción se fija en el controlador al terminar de recibir; los archivos llegan desde disco y se borran después', async () => {
    const antes = archivosTemporales();
    let rutaDuranteElEnvio = '';
    let recibido: Date | undefined;
    entregas.enviarIntento.mockImplementation(async (...args: unknown[]) => {
      const archivos = args[2] as { path?: string; buffer?: Buffer; originalname: string }[];
      expect(archivos).toHaveLength(2);
      expect(archivos[0]!.buffer).toBeUndefined(); // no se guarda en memoria
      rutaDuranteElEnvio = archivos[0]!.path!;
      expect(existsSync(rutaDuranteElEnvio)).toBe(true);
      expect(args[3]).toEqual({ intentosVistos: 2, comentario: 'Hola' });
      recibido = args[4] as Date;
      return { intento: {}, actividad: {} };
    });
    const inicio = Date.now();
    const res = await request(app.getHttpServer())
      .post('/mi-curso/actividades/act1/intentos')
      .set(como('alumno'))
      .field('intentosVistos', '2')
      .field('comentario', 'Hola')
      .attach('archivos', Buffer.from('%PDF-1.4 uno'), 'uno.pdf')
      .attach('archivos', Buffer.from('%PDF-1.4 dos'), 'dos.pdf');
    expect(res.status).toBe(201);
    expect(recibido).toBeInstanceOf(Date);
    expect(recibido!.getTime()).toBeGreaterThanOrEqual(inicio);
    expect(recibido!.getTime()).toBeLessThanOrEqual(Date.now());
    expect(entregas.comprobarEnvioPrevio).toHaveBeenCalledWith('u-alumno', 'act1', expect.any(Date));
    await new Promise((r) => setTimeout(r, 50));
    expect(existsSync(rutaDuranteElEnvio)).toBe(false);
    expect(archivosTemporales()).toBe(antes);
  });

  it('si el servicio falla, los temporales también se borran', async () => {
    const antes = archivosTemporales();
    entregas.enviarIntento.mockRejectedValue(new NotFoundException({ error: 'no-encontrado', mensaje: 'x' }));
    const res = await request(app.getHttpServer()).post('/mi-curso/actividades/act1/intentos').set(como('alumno')).field('intentosVistos', '0').attach('archivos', Buffer.from('%PDF-1.4'), 'a.pdf');
    expect(res.status).toBe(404);
    await new Promise((r) => setTimeout(r, 50));
    expect(archivosTemporales()).toBe(antes);
  });

  it('la guardia previa rechaza ANTES de multer: no se recibe ni se guarda nada, ni se llama al servicio', async () => {
    const antes = archivosTemporales();
    entregas.comprobarEnvioPrevio.mockRejectedValue(new NotFoundException({ error: 'no-encontrado', mensaje: 'La actividad no existe.' }));
    const res = await request(app.getHttpServer()).post('/mi-curso/actividades/act1/intentos').set(como('alumno')).field('intentosVistos', '0').attach('archivos', Buffer.from('%PDF-1.4'), 'a.pdf');
    expect(res.status).toBe(404);
    expect(entregas.enviarIntento).not.toHaveBeenCalled();
    expect(archivosTemporales()).toBe(antes);

    actividades.comprobarGestionPrevia.mockRejectedValue(new NotFoundException({ error: 'no-encontrado', mensaje: 'La actividad no existe.' }));
    const adj = await request(app.getHttpServer()).post('/tutor/actividades/act1/adjuntos').set(como('tutor')).attach('archivo', Buffer.from('%PDF-1.4'), 'a.pdf');
    expect(adj.status).toBe(404);
    expect(actividades.agregarAdjunto).not.toHaveBeenCalled();
    expect(archivosTemporales()).toBe(antes);
  });

  it('calificar: solo el tutor; el estudiante recibe 403 y el servicio no se llama', async () => {
    const http = request(app.getHttpServer());
    expect((await http.put('/tutor/entregas/e1/calificacion').set(como('alumno')).send({ intentoId: 'i1', nota: 80 })).status).toBe(403);
    expect((await http.post('/tutor/actividades/a1/publicar-calificaciones').set(como('alumno'))).status).toBe(403);
    // D-220: la ruta anterior se retiró (la bandeja es GET /tutor/por-revisar).
    expect((await http.get('/tutor/entregas-por-revisar').set(como('alumno'))).status).toBe(404);
    expect(calificaciones.calificar).not.toHaveBeenCalled();
  });

  it('calificar valida la nota (0 a 100, 2 decimales) y pasa la sesión y la entrega al servicio', async () => {
    const http = request(app.getHttpServer());
    for (const nota of [101, -1, 85.555, 'ochenta']) {
      expect((await http.put('/tutor/entregas/e1/calificacion').set(como('tutor')).send({ intentoId: 'i1', nota })).status).toBe(400);
    }
    expect((await http.put('/tutor/entregas/e1/calificacion').set(como('tutor')).send({ intentoId: 'i1', nota: 85.5, extra: 1 })).status).toBe(400);
    const ok = await http.put('/tutor/entregas/e1/calificacion').set(como('tutor')).send({ intentoId: 'i1', nota: 85.5, retroalimentacion: 'Bien' });
    expect(ok.status).toBe(200);
    expect(calificaciones.calificar).toHaveBeenCalledWith(expect.objectContaining({ id: 'u-tutor' }), 'e1', { intentoId: 'i1', nota: 85.5, retroalimentacion: 'Bien' });
    expect((await http.post('/tutor/entregas/e1/penalizacion').set(como('tutor')).send({ puntos: 5 })).status).toBe(400); // sin motivo
    expect((await http.post('/tutor/entregas/e1/ajustes/m1').set(como('tutor')).send({ nota: 70 })).status).toBe(400); // sin justificación
  });

  it('la guardia de la retroalimentación rechaza ANTES de multer', async () => {
    const antes = archivosTemporales();
    calificaciones.comprobarCalificacionPrevia.mockRejectedValue(new NotFoundException({ error: 'no-encontrado', mensaje: 'La entrega no existe.' }));
    const r = await request(app.getHttpServer()).post('/tutor/entregas/e1/retroalimentacion/archivos').set(como('tutor')).attach('archivo', Buffer.from('%PDF-1.4'), 'a.pdf');
    expect(r.status).toBe(404);
    expect(calificaciones.agregarArchivo).not.toHaveBeenCalled();
    expect(archivosTemporales()).toBe(antes);
  });

  // ------------------------------------------------------------------ plazos: extensiones y reaperturas (fase C)

  const SOLICITUD = { tipo: 'extension', alcance: 'seleccionados', matriculaIds: ['m1'], nuevaFecha: '2026-12-30T18:00', motivo: 'Problemas de conexión' };

  it('plazos: el tutor solicita y cancela pero NUNCA aprueba, rechaza, concede ni lista las de administración (403)', async () => {
    const http = request(app.getHttpServer());
    const t = como('tutor');
    expect((await http.post('/solicitudes-plazo/s1/aprobar').set(t).send({})).status).toBe(403);
    expect((await http.post('/solicitudes-plazo/s1/rechazar').set(t).send({ motivo: 'No' })).status).toBe(403);
    expect((await http.post('/actividades/a1/concesiones-plazo').set(t).send(SOLICITUD)).status).toBe(403);
    expect((await http.get('/solicitudes-plazo').set(t)).status).toBe(403);
    expect((await http.get('/actividades/a1/plazos').set(t)).status).toBe(403);
    expect(plazos.aprobar).not.toHaveBeenCalled();
    expect(plazos.rechazar).not.toHaveBeenCalled();
    expect(plazos.conceder).not.toHaveBeenCalled();
    expect((await http.post('/tutor/actividades/a1/solicitudes-plazo').set(t).send(SOLICITUD)).status).toBe(201);
    expect((await http.post('/tutor/solicitudes-plazo/s1/cancelar').set(t)).status).toBe(200);
    expect((await http.get('/tutor/actividades/a1/plazos').set(t)).status).toBe(200);
  });

  it('plazos: el estudiante no entra en ninguna ruta de plazos, y administración no solicita ni cancela como tutor (403)', async () => {
    const http = request(app.getHttpServer());
    for (const [metodo, ruta] of [['get', '/tutor/actividades/a1/plazos'], ['post', '/tutor/actividades/a1/solicitudes-plazo'], ['post', '/tutor/solicitudes-plazo/s1/cancelar'], ['get', '/solicitudes-plazo'], ['get', '/actividades/a1/plazos'], ['post', '/solicitudes-plazo/s1/aprobar'], ['post', '/actividades/a1/concesiones-plazo']] as const) {
      const r = await http[metodo](ruta).set(como('alumno')).send(SOLICITUD);
      expect([ruta, r.status]).toEqual([ruta, 403]);
    }
    expect((await http.post('/tutor/actividades/a1/solicitudes-plazo').set(como('coord')).send(SOLICITUD)).status).toBe(403);
    expect((await http.post('/tutor/solicitudes-plazo/s1/cancelar').set(como('admin'))).status).toBe(403);
    expect(plazos.solicitar).not.toHaveBeenCalled();
    expect(plazos.cancelar).not.toHaveBeenCalled();
  });

  it('plazos: el coordinador y el administrador resuelven y conceden; el alcance sale de la sesión', async () => {
    const http = request(app.getHttpServer());
    expect((await http.post('/solicitudes-plazo/s1/aprobar').set(como('admin')).send({})).status).toBe(200);
    expect(plazos.aprobar).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'u-admin' }), undefined, 's1', {});
    expect((await http.post('/solicitudes-plazo/s1/rechazar').set(como('coord')).send({ motivo: 'Fuera de plazo' })).status).toBe(200);
    expect(plazos.rechazar).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'u-coord' }), [], 's1', { motivo: 'Fuera de plazo' });
    expect((await http.post('/actividades/a1/concesiones-plazo').set(como('coord')).send(SOLICITUD)).status).toBe(201);
    expect(plazos.conceder).toHaveBeenCalledWith(expect.objectContaining({ id: 'u-coord' }), [], 'a1', SOLICITUD);
    expect((await http.get('/solicitudes-plazo?estado=pendiente').set(como('admin'))).status).toBe(200);
    expect(plazos.listar).toHaveBeenLastCalledWith(undefined, 'pendiente', 'u-admin');
    expect((await http.get('/solicitudes-plazo?estado=otra').set(como('admin'))).status).toBe(400);
  });

  it('plazos: la solicitud valida tipo, alcance, fecha, motivo y campos extra (400) sin llamar al servicio', async () => {
    const http = request(app.getHttpServer());
    const malas = [
      { ...SOLICITUD, tipo: 'prorroga' },
      { ...SOLICITUD, alcance: 'algunos' },
      { ...SOLICITUD, nuevaFecha: '30/12/2026' },
      { ...SOLICITUD, nuevaFecha: '2026-12-30T18:00:00Z' },
      { ...SOLICITUD, motivo: 'ab' },
      { ...SOLICITUD, motivo: 'x'.repeat(2001) },
      { ...SOLICITUD, matriculaIds: [1] },
      { ...SOLICITUD, intentosExtra: 2 },
    ];
    for (const cuerpo of malas) expect((await http.post('/tutor/actividades/a1/solicitudes-plazo').set(como('tutor')).send(cuerpo)).status).toBe(400);
    expect(plazos.solicitar).not.toHaveBeenCalled();
  });
});
