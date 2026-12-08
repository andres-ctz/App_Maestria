import { Module, UnauthorizedException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { Readable } from 'node:stream';
import { AuthService } from '../auth/auth.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { NotFoundException } from '@nestjs/common';
import { ConfiguracionInicialController, InstitucionAdministracionController, InstitucionPublicaController, MensajeTamanoLogotipo } from './institucion.controller.js';
import { InstitucionService } from './institucion.service.js';

const jest = import.meta.jest;

const usuarios: Record<string, { id: string; roles: string[] }> = {
  admin: { id: 'u-admin', roles: ['administrador'] },
  coord: { id: 'u-coord', roles: ['coordinador'] },
  tutor: { id: 'u-tutor', roles: ['tutor'] },
  alumno: { id: 'u-alumno', roles: ['postulante'] },
};

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

describe('controladores de la configuración institucional (HTTP real, sin base de datos)', () => {
  let app: INestApplication;
  const servicio = {
    publica: jest.fn(async () => ({ version: 3, nombre: 'Precursus', unidad: null, contacto: { correo: null, telefono: null, direccion: null, sitioWeb: null }, logotipo: null })),
    administracion: jest.fn(async () => ({ version: 3 })),
    estado: jest.fn(async () => ({ informacionConfirmada: false })),
    actualizarDatos: jest.fn(async () => ({ version: 4 })),
    subirLogotipo: jest.fn(async (..._a: unknown[]) => ({ version: 4 })),
    retirarLogotipo: jest.fn(async () => ({ version: 4 })),
    abrirLogotipo: jest.fn(async (v: number) => {
      if (v !== 2) throw new NotFoundException({ error: 'no-encontrado', mensaje: 'El logotipo no existe.' });
      return { contenido: Readable.from([PNG]), tamano: PNG.length };
    }),
    configuracionInicial: jest.fn(async () => ({ completo: false, pasos: [] })),
  };

  beforeAll(async () => {
    @Module({
      imports: [ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 1000 }] })],
      controllers: [InstitucionPublicaController, InstitucionAdministracionController, ConfiguracionInicialController],
      providers: [
        RolesGuard,
        MensajeTamanoLogotipo,
        { provide: InstitucionService, useValue: servicio },
        {
          provide: AuthService,
          useValue: {
            validarSesion: async (token?: string) => {
              if (!token || !usuarios[token]) throw new UnauthorizedException();
              return { sesionId: 's', usuario: usuarios[token] };
            },
          },
        },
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

  const como = (rol: string) => ({ Cookie: `am_sesion=${rol}` });
  const http = () => request(app.getHttpServer());
  const datos = { version: 3, nombre: 'Universidad de Prueba', unidad: 'Escuela de Posgrado', correo: 'contacto@posgrado.example', telefono: '+593 2 000 0000', sitioWeb: 'https://posgrado.example' };

  it('GET /institucion es público (sin sesión) y no expone campos internos', async () => {
    const r = await http().get('/institucion');
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['contacto', 'logotipo', 'nombre', 'unidad', 'version']);
  });

  it('GET /institucion/estado exige sesión pero cualquier rol', async () => {
    expect((await http().get('/institucion/estado')).status).toBe(401);
    for (const rol of Object.keys(usuarios)) expect([rol, (await http().get('/institucion/estado').set(como(rol))).status]).toEqual([rol, 200]);
  });

  it('el logotipo público sirve el PNG con caché inmutable por versión, nosniff y en línea; una versión vieja es 404 sin esa caché', async () => {
    const r = await http().get('/institucion/logotipo?v=2').buffer(true).parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (p: Buffer) => partes.push(p));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('image/png');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(r.headers['content-disposition']).toMatch(/^inline/);
    expect(Buffer.from(r.body as Buffer).equals(PNG)).toBe(true);
    const viejo = await http().get('/institucion/logotipo?v=1');
    expect(viejo.status).toBe(404);
    expect(viejo.headers['cache-control'] ?? '').not.toMatch(/immutable/);
    for (const mala of ['', '?v=abc', '?v=0', '?v=-1', '?v=1.5']) expect([mala, (await http().get(`/institucion/logotipo${mala}`)).status]).toEqual([mala, 400]);
  });

  it('administración: 401 sin sesión y 403 para coordinador, tutor y postulante, en la lectura y en cada escritura', async () => {
    const rutas = [
      () => http().get('/administracion/institucion'),
      () => http().put('/administracion/institucion/datos').send(datos),
      () => http().post('/administracion/institucion/logotipo').field('version', '3').attach('archivo', PNG, { filename: 'a.png', contentType: 'image/png' }),
      () => http().delete('/administracion/institucion/logotipo?version=3'),
      () => http().get('/administracion/configuracion-inicial'),
    ];
    for (const ruta of rutas) expect((await ruta()).status).toBe(401);
    for (const rol of ['coord', 'tutor', 'alumno']) for (const ruta of rutas) expect((await ruta().set(como(rol))).status).toBe(403);
    expect(servicio.administracion).not.toHaveBeenCalled();
    expect(servicio.actualizarDatos).not.toHaveBeenCalled();
    expect(servicio.subirLogotipo).not.toHaveBeenCalled();
    expect(servicio.retirarLogotipo).not.toHaveBeenCalled();
    expect(servicio.configuracionInicial).not.toHaveBeenCalled();
  });

  it('el administrador lee, guarda datos, sube y retira el logotipo', async () => {
    expect((await http().get('/administracion/institucion').set(como('admin'))).status).toBe(200);
    expect((await http().put('/administracion/institucion/datos').set(como('admin')).send(datos)).status).toBe(200);
    const sube = await http().post('/administracion/institucion/logotipo').set(como('admin')).field('version', '3').attach('archivo', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(sube.status).toBe(201);
    expect(servicio.subirLogotipo.mock.calls[0]![1]).toBe(3);
    expect((await http().delete('/administracion/institucion/logotipo?version=3').set(como('admin'))).status).toBe(200);
    expect((await http().get('/administracion/configuracion-inicial').set(como('admin'))).status).toBe(200);
  });

  it('un cuerpo inválido es 400 y no llega al servicio; los vacíos opcionales llegan como nulos', async () => {
    expect((await http().put('/administracion/institucion/datos').set(como('admin')).send({ ...datos, nombre: '' })).status).toBe(400);
    expect((await http().put('/administracion/institucion/datos').set(como('admin')).send({ ...datos, colorPrincipal: '#ffffff' })).status).toBe(400);
    expect(servicio.actualizarDatos).not.toHaveBeenCalled();
    expect((await http().put('/administracion/institucion/datos').set(como('admin')).send({ ...datos, unidad: '  ', correo: '', sitioWeb: '', nombre: '  Universidad  ' })).status).toBe(200);
    expect(servicio.actualizarDatos.mock.calls[0]![1]).toMatchObject({ nombre: 'Universidad', unidad: null, correo: null, sitioWeb: null });
  });

  it('el logotipo de más de 2 MB se rechaza con 413 antes de llegar al servicio', async () => {
    const grande = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    const r = await http().post('/administracion/institucion/logotipo').set(como('admin')).field('version', '3').attach('archivo', grande, { filename: 'a.png', contentType: 'image/png' });
    expect(r.status).toBe(413);
    expect(r.body).toMatchObject({ error: 'archivo-grande', mensaje: 'El logotipo supera el tamaño máximo de 2 MB.' });
    expect(servicio.subirLogotipo).not.toHaveBeenCalled();
  });

  it('subir sin versión es 400 y retirar sin versión también', async () => {
    expect((await http().post('/administracion/institucion/logotipo').set(como('admin')).attach('archivo', PNG, { filename: 'a.png', contentType: 'image/png' })).status).toBe(400);
    expect((await http().delete('/administracion/institucion/logotipo').set(como('admin'))).status).toBe(400);
  });

  it('el logotipo (URL inmutable) no cuenta para el límite de 120 por minuto; el resto de lecturas públicas sí (D-376)', async () => {
    const logotipo: number[] = [];
    for (let i = 0; i < 125; i += 1) logotipo.push((await http().get('/institucion/logotipo?v=2')).status);
    expect(logotipo.every((e) => e === 200)).toBe(true);
    const lectura: number[] = [];
    for (let i = 0; i < 125; i += 1) lectura.push((await http().get('/institucion')).status);
    expect(lectura).toContain(429);
  });
});
