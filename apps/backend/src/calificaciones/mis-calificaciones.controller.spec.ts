import { ConflictException, Module, NotFoundException, UnauthorizedException, ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AuthService } from '../auth/auth.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { MisCalificacionesController } from './cierres.controller.js';
import { MisCalificacionesService } from './mis-calificaciones.service.js';

const jest = import.meta.jest;

const usuarios: Record<string, { id: string; roles: string[] }> = {
  alumno: { id: 'u-alumno', roles: ['postulante'] },
  tutor: { id: 'u-tutor', roles: ['tutor'] },
  coord: { id: 'u-coord', roles: ['coordinador'] },
  admin: { id: 'u-admin', roles: ['administrador'] },
};

describe('reporte final del estudiante (HTTP real, sin base de datos; D-388, D-420)', () => {
  let app: INestApplication;
  const servicio = { listar: jest.fn(), reporteFinal: jest.fn() };

  beforeAll(async () => {
    @Module({
      imports: [ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 10 }] })],
      controllers: [MisCalificacionesController],
      providers: [
        RolesGuard,
        { provide: MisCalificacionesService, useValue: servicio },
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
  const como = (rol: keyof typeof usuarios) => ({ Cookie: `am_sesion=${rol}` });
  const http = () => request(app.getHttpServer());
  const RUTA = '/mi-curso/calificaciones/mat-1/reporte-final';

  it('el estudiante descarga el PDF: 200, application/pdf, no-store y nombre sin datos personales', async () => {
    servicio.reporteFinal.mockResolvedValue({ contenido: Buffer.from('%PDF-1.7 prueba'), nombreArchivo: 'reporte-final-20261207-2230.pdf' });
    const r = await http().get(RUTA).set(como('alumno'));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('application/pdf');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['content-disposition']).toBe('attachment; filename="reporte-final-20261207-2230.pdf"');
    expect(servicio.reporteFinal).toHaveBeenCalledWith('u-alumno', 'mat-1');
  });

  it('matrícula ajena o retirada: 404; sin todos los cierres publicados: 409 reporte-no-disponible', async () => {
    servicio.reporteFinal.mockRejectedValueOnce(new NotFoundException({ error: 'no-encontrado', mensaje: 'La matrícula no existe.' }));
    expect((await http().get(RUTA).set(como('alumno'))).status).toBe(404);
    servicio.reporteFinal.mockRejectedValueOnce(new ConflictException({ error: 'reporte-no-disponible', mensaje: 'No disponible.' }));
    const r = await http().get(RUTA).set(como('alumno'));
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('reporte-no-disponible');
  });

  it('sin sesión 401; los roles de gestión y el tutor no lo descargan (403)', async () => {
    expect((await http().get(RUTA)).status).toBe(401);
    for (const rol of ['tutor', 'coord', 'admin'] as const) {
      expect([rol, (await http().get(RUTA).set(como(rol))).status]).toEqual([rol, 403]);
    }
    expect(servicio.reporteFinal).not.toHaveBeenCalled();
  });

  it('límite de 10 descargas por minuto', async () => {
    servicio.reporteFinal.mockResolvedValue({ contenido: Buffer.from('%PDF-'), nombreArchivo: 'reporte-final-20261207-2230.pdf' });
    const estados: number[] = [];
    for (let i = 0; i < 11; i += 1) estados.push((await http().get(RUTA).set(como('alumno'))).status);
    expect(estados.at(-1)).toBe(429);
  });
});
