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
import { EntregasService } from './entregas.service.js';
import { GuardiaEnvioIntento, GuardiaSubidaAdjunto, LimpiarTemporales, MensajeTamano, opcionesMulter } from './subida.js';

const jest = import.meta.jest;

const usuarios: Record<string, { id: string; roles: string[] }> = {
  alumno: { id: 'u-alumno', roles: ['postulante'] },
  tutor: { id: 'u-tutor', roles: ['tutor'] },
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

  beforeAll(async () => {
    @Global()
    @Module({ providers: [{ provide: ConfigService, useValue: { get: (k: string) => (k === 'ARCHIVO_TAMANO_MAXIMO_MB' ? 1 : undefined) } }], exports: [ConfigService] })
    class ConfigDePrueba {}

    @Module({
      imports: [ConfigDePrueba, MulterModule.registerAsync({ inject: [ConfigService], useFactory: (c: ConfigService) => opcionesMulter(c) })],
      controllers: [TutorActividadesController, MisActividadesController, GestionActividadesController],
      providers: [
        RolesGuard,
        GuardiaEnvioIntento,
        GuardiaSubidaAdjunto,
        MensajeTamano,
        LimpiarTemporales,
        { provide: AuthService, useValue: { validarSesion: async (token: string) => ({ sesionId: 's', usuario: usuarios[token] }) } },
        { provide: ActividadesService, useValue: actividades },
        { provide: EntregasService, useValue: entregas },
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
});
