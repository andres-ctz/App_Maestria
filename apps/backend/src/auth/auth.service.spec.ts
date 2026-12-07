import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { INACTIVIDAD_MAXIMA_MS, hashContrasena, hashToken } from './credenciales.js';

const jest = import.meta.jest;

function crearPrismaMock() {
  return {
    usuario: { findUnique: jest.fn(), update: jest.fn() },
    matricula: { count: jest.fn(async () => 0) },
    sesion: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(async (ops: unknown[]) => ops),
  };
}

async function codigoDeError(promesa: Promise<unknown>): Promise<{ tipo: string; error: string }> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof UnauthorizedException || e instanceof ForbiddenException) {
      return { tipo: e.constructor.name, error: (e.getResponse() as { error: string }).error };
    }
    throw e;
  }
  throw new Error('Se esperaba un error');
}

describe('AuthService', () => {
  let prisma: ReturnType<typeof crearPrismaMock>;
  let servicio: AuthService;
  let hashValido: string;

  const usuarioBase = {
    id: 'u1',
    nombres: 'Ricardo',
    apellidos: 'Salazar',
    correo: 'rsalazar@posgrado.example',
    estado: 'activo',
    protegida: true,
    roles: [{ rol: 'administrador' }],
    correoVerificadoEn: new Date(),
  };

  beforeAll(async () => {
    hashValido = await hashContrasena('Maestria2026');
  });

  beforeEach(async () => {
    prisma = crearPrismaMock();
    servicio = new AuthService(prisma as unknown as PrismaService);
    await servicio.onModuleInit();
  });

  describe('iniciarSesion', () => {
    it('crea la sesión, guarda solo el hash del token y no devuelve datos sensibles', async () => {
      prisma.usuario.findUnique.mockResolvedValue({ ...usuarioBase, contrasenaHash: hashValido });

      const { token, usuario } = await servicio.iniciarSesion(' RSalazar@Posgrado.Example ', 'Maestria2026');

      expect(prisma.usuario.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { correo: 'rsalazar@posgrado.example' } }),
      );
      const datosSesion = prisma.sesion.create.mock.calls[0][0] as { data: { tokenHash: string } };
      expect(datosSesion.data.tokenHash).toBe(hashToken(token));
      expect(usuario).toEqual({
        id: 'u1',
        nombres: 'Ricardo',
        apellidos: 'Salazar',
        correo: 'rsalazar@posgrado.example',
        roles: ['administrador'],
        estado: 'activo',
        protegida: true,
      });
      expect(usuario).not.toHaveProperty('contrasenaHash');
    });

    it('responde «credenciales» si la contraseña es incorrecta', async () => {
      prisma.usuario.findUnique.mockResolvedValue({ ...usuarioBase, contrasenaHash: hashValido });
      await expect(codigoDeError(servicio.iniciarSesion(usuarioBase.correo, 'Otra2026x'))).resolves.toEqual({
        tipo: 'UnauthorizedException',
        error: 'credenciales',
      });
      expect(prisma.sesion.create).not.toHaveBeenCalled();
    });

    it('responde «credenciales» igual si el correo no existe o la cuenta no tiene contraseña', async () => {
      prisma.usuario.findUnique.mockResolvedValueOnce(null);
      await expect(codigoDeError(servicio.iniciarSesion('nadie@correo.example', 'Maestria2026'))).resolves.toEqual({
        tipo: 'UnauthorizedException',
        error: 'credenciales',
      });

      prisma.usuario.findUnique.mockResolvedValueOnce({ ...usuarioBase, contrasenaHash: null });
      await expect(codigoDeError(servicio.iniciarSesion(usuarioBase.correo, 'Maestria2026'))).resolves.toEqual({
        tipo: 'UnauthorizedException',
        error: 'credenciales',
      });
    });

    it('no deja entrar a una cuenta desactivada (§2.10)', async () => {
      prisma.usuario.findUnique.mockResolvedValue({ ...usuarioBase, estado: 'inactivo', contrasenaHash: hashValido });
      await expect(codigoDeError(servicio.iniciarSesion(usuarioBase.correo, 'Maestria2026'))).resolves.toEqual({
        tipo: 'ForbiddenException',
        error: 'desactivada',
      });
    });

    it('exige el correo verificado (§2.6)', async () => {
      prisma.usuario.findUnique.mockResolvedValue({
        ...usuarioBase,
        correoVerificadoEn: null,
        contrasenaHash: hashValido,
      });
      await expect(codigoDeError(servicio.iniciarSesion(usuarioBase.correo, 'Maestria2026'))).resolves.toEqual({
        tipo: 'ForbiddenException',
        error: 'correo-no-verificado',
      });
    });
  });

  describe('situación del postulante', () => {
    const postulante = { ...usuarioBase, id: 'u9', roles: [{ rol: 'postulante' }] };

    it('al iniciar sesión y al validarla, un postulante recibe si tiene una matrícula vigente o finalizada (curso Finalizado)', async () => {
      prisma.matricula.count.mockResolvedValue(1);
      prisma.usuario.findUnique.mockResolvedValue({ ...postulante, contrasenaHash: hashValido });
      const { usuario } = await servicio.iniciarSesion(postulante.correo, 'Maestria2026');
      expect(usuario.situacion).toEqual({ tieneMatricula: true });
      expect(prisma.matricula.count).toHaveBeenCalledWith({ where: { estudianteId: 'u9', estado: { in: ['vigente', 'finalizada'] } } });

      prisma.matricula.count.mockResolvedValue(0);
      prisma.sesion.findUnique.mockResolvedValue({ id: 's1', revocadaEn: null, ultimaActividadEn: new Date(), usuario: postulante });
      expect((await servicio.validarSesion('token')).usuario.situacion).toEqual({ tieneMatricula: false });
    });

    it('sin rol de postulante no se consulta ni se devuelve la situación', async () => {
      prisma.sesion.findUnique.mockResolvedValue({ id: 's1', revocadaEn: null, ultimaActividadEn: new Date(), usuario: usuarioBase });
      const { usuario } = await servicio.validarSesion('token');
      expect(usuario).not.toHaveProperty('situacion');
      expect(prisma.matricula.count).not.toHaveBeenCalled();
    });
  });

  describe('validarSesion', () => {
    const sesionActiva = (ultimaActividadEn: Date, estado = 'activo') => ({
      id: 's1',
      revocadaEn: null,
      ultimaActividadEn,
      usuario: { ...usuarioBase, estado },
    });

    it('rechaza una petición sin token', async () => {
      await expect(codigoDeError(servicio.validarSesion(undefined))).resolves.toMatchObject({
        error: 'sesion-no-valida',
      });
    });

    it('acepta una sesión reciente sin reescribir la actividad', async () => {
      prisma.sesion.findUnique.mockResolvedValue(sesionActiva(new Date()));
      const { usuario } = await servicio.validarSesion('token');
      expect(usuario.correo).toBe(usuarioBase.correo);
      expect(prisma.sesion.update).not.toHaveBeenCalled();
    });

    it('renueva la actividad si pasó más de un minuto', async () => {
      prisma.sesion.findUnique.mockResolvedValue(sesionActiva(new Date(Date.now() - 5 * 60_000)));
      await servicio.validarSesion('token');
      expect(prisma.sesion.update).toHaveBeenCalledTimes(1);
    });

    it('cierra la sesión tras 30 minutos de inactividad (D-005)', async () => {
      prisma.sesion.findUnique.mockResolvedValue(sesionActiva(new Date(Date.now() - INACTIVIDAD_MAXIMA_MS - 1000)));
      await expect(codigoDeError(servicio.validarSesion('token'))).resolves.toMatchObject({
        error: 'sesion-expirada',
      });
      expect(prisma.sesion.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 's1', revocadaEn: null } }),
      );
    });

    it('rechaza sesiones revocadas o de cuentas desactivadas', async () => {
      prisma.sesion.findUnique.mockResolvedValueOnce({ ...sesionActiva(new Date()), revocadaEn: new Date() });
      await expect(codigoDeError(servicio.validarSesion('token'))).resolves.toMatchObject({
        error: 'sesion-no-valida',
      });

      prisma.sesion.findUnique.mockResolvedValueOnce(sesionActiva(new Date(), 'inactivo'));
      await expect(codigoDeError(servicio.validarSesion('token'))).resolves.toMatchObject({
        error: 'sesion-no-valida',
      });
    });
  });

  it('cerrarSesion revoca por hash del token y no hace nada sin token', async () => {
    await servicio.cerrarSesion(undefined);
    expect(prisma.sesion.updateMany).not.toHaveBeenCalled();

    await servicio.cerrarSesion('abc');
    expect(prisma.sesion.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: hashToken('abc'), revocadaEn: null } }),
    );
  });
});
