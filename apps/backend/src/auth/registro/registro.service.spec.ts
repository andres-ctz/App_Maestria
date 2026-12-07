import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AuditoriaService } from '../../auditoria/auditoria.service.js';
import type { CorreoService } from '../../correo/correo.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { hashToken } from '../credenciales.js';
import type { RegistroDto } from './registro.dto.js';
import { normalizarIdentificacion } from '../../comun/identificacion.js';
import { MENSAJE_REVISA_CORREO, RegistroService } from './registro.service.js';

const jest = import.meta.jest;

const dto: RegistroDto = {
  tipoIdentificacion: 'cedula',
  numeroIdentificacion: '99 1234 5678',
  nombres: '  Ana  María ',
  apellidos: 'Torres',
  correo: 'Ana.Torres@Correo.example',
  telefono: '+593 99 123 4567',
  contrasena: 'Postula2026',
};

function crear() {
  const tx = {
    usuario: { create: jest.fn(async () => ({ id: 'nuevo' })), update: jest.fn() },
    tokenCuenta: { update: jest.fn() },
  };
  const prisma = {
    usuario: { findUnique: jest.fn(async () => null) },
    tokenCuenta: { findUnique: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
    $transaction: jest.fn(async (arg: unknown) =>
      typeof arg === 'function' ? (arg as (t: typeof tx) => Promise<unknown>)(tx) : Promise.all(arg as unknown[]),
    ),
  };
  const auditoria = { registrar: jest.fn() };
  const correo = { enviar: jest.fn(async () => true) };
  const config = { get: (_: string, defecto: unknown) => defecto } as unknown as ConfigService;
  const servicio = new RegistroService(
    prisma as unknown as PrismaService,
    auditoria as unknown as AuditoriaService,
    correo as unknown as CorreoService,
    config,
  );
  return { prisma, tx, auditoria, correo, servicio };
}

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof BadRequestException || e instanceof ConflictException) return (e.getResponse() as { error: string }).error;
    throw e;
  }
  throw new Error('Se esperaba un error');
}

describe('normalizarIdentificacion', () => {
  it('acepta cédulas de 10 dígitos y pasaportes alfanuméricos', () => {
    expect(normalizarIdentificacion('cedula', '99 1234-5678')).toBe('9912345678');
    expect(normalizarIdentificacion('cedula', '12345')).toBeNull();
    expect(normalizarIdentificacion('cedula', '99123456AB')).toBeNull();
    expect(normalizarIdentificacion('pasaporte', 'ab12345')).toBe('AB12345');
    expect(normalizarIdentificacion('pasaporte', 'a#1')).toBeNull();
  });
});

describe('RegistroService', () => {
  describe('registrar', () => {
    it('crea un postulante sin verificar, con token de verificación, auditoría y correo', async () => {
      const { tx, auditoria, correo, servicio } = crear();

      await expect(servicio.registrar(dto, '::1')).resolves.toEqual({ mensaje: MENSAJE_REVISA_CORREO });

      const datos = (tx.usuario.create.mock.calls[0] as unknown as [{ data: Record<string, any> }])[0].data;
      expect(datos).toMatchObject({
        correo: 'ana.torres@correo.example',
        nombres: 'Ana María',
        numeroIdentificacion: '9912345678',
        roles: { create: { rol: 'postulante' } },
      });
      expect(datos.contrasenaHash.startsWith('$argon2id$')).toBe(true);
      expect(datos).not.toHaveProperty('correoVerificadoEn');
      expect(datos.tokens.create.tipo).toBe('verificacion_correo');
      expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'usuario.registrado' }), tx);

      const enviado = (correo.enviar.mock.calls[0] as unknown as [{ para: string; texto: string }])[0];
      expect(enviado.para).toBe('ana.torres@correo.example');
      const token = decodeURIComponent(/token=([^\s]+)/.exec(enviado.texto)![1]);
      // En la base solo queda el hash del token que viaja en el enlace.
      expect(datos.tokens.create.tokenHash).toBe(hashToken(token));
    });

    it('rechaza contraseñas débiles e identificaciones inválidas', async () => {
      const { servicio } = crear();
      await expect(codigo(servicio.registrar({ ...dto, contrasena: 'debil' }))).resolves.toBe('contrasena-debil');
      await expect(codigo(servicio.registrar({ ...dto, numeroIdentificacion: '123' }))).resolves.toBe('identificacion-invalida');
    });

    it('si el correo ya existe responde igual y avisa al dueño por correo, sin crear otra cuenta', async () => {
      const { prisma, tx, correo, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValueOnce({
        id: 'u1',
        nombres: 'Ana',
        correoVerificadoEn: new Date(),
        estado: 'activo',
      } as never);

      await expect(servicio.registrar(dto)).resolves.toEqual({ mensaje: MENSAJE_REVISA_CORREO });
      expect(tx.usuario.create).not.toHaveBeenCalled();
      expect((correo.enviar.mock.calls[0] as unknown as [{ asunto: string }])[0].asunto).toBe('Ya tienes una cuenta');
    });

    it('si la identificación ya está registrada con otro correo, lo indica', async () => {
      const { prisma, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'otro' } as never);
      await expect(codigo(servicio.registrar(dto))).resolves.toBe('identificacion-registrada');
    });
  });

  describe('verificarCorreo', () => {
    const registro = (extra: Record<string, unknown> = {}) => ({
      id: 't1',
      tipo: 'verificacion_correo',
      usadoEn: null,
      expiraEn: new Date(Date.now() + 60_000),
      usuario: { id: 'u1', correoVerificadoEn: null },
      ...extra,
    });

    it('confirma el correo, marca el token como usado y lo audita', async () => {
      const { prisma, tx, auditoria, servicio } = crear();
      prisma.tokenCuenta.findUnique.mockResolvedValue(registro());
      await servicio.verificarCorreo('token-de-prueba-suficientemente-largo');
      expect(prisma.tokenCuenta.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tokenHash: hashToken('token-de-prueba-suficientemente-largo') } }),
      );
      expect(tx.tokenCuenta.update).toHaveBeenCalled();
      expect(tx.usuario.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'u1' }, data: { correoVerificadoEn: expect.any(Date) } }),
      );
      expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'usuario.correo_verificado' }), tx);
    });

    it('rechaza tokens desconocidos, de otro tipo, usados o vencidos', async () => {
      const { prisma, servicio } = crear();
      prisma.tokenCuenta.findUnique.mockResolvedValueOnce(null);
      await expect(codigo(servicio.verificarCorreo('x'.repeat(30)))).resolves.toBe('token-invalido');
      prisma.tokenCuenta.findUnique.mockResolvedValueOnce(registro({ tipo: 'recuperacion_contrasena' }));
      await expect(codigo(servicio.verificarCorreo('x'.repeat(30)))).resolves.toBe('token-invalido');
      prisma.tokenCuenta.findUnique.mockResolvedValueOnce(registro({ usadoEn: new Date() }));
      await expect(codigo(servicio.verificarCorreo('x'.repeat(30)))).resolves.toBe('token-invalido');
      prisma.tokenCuenta.findUnique.mockResolvedValueOnce(registro({ expiraEn: new Date(Date.now() - 1000) }));
      await expect(codigo(servicio.verificarCorreo('x'.repeat(30)))).resolves.toBe('token-expirado');
    });

    it('si el correo ya estaba confirmado responde bien sin volver a escribir', async () => {
      const { prisma, tx, servicio } = crear();
      prisma.tokenCuenta.findUnique.mockResolvedValue(registro({ usuario: { id: 'u1', correoVerificadoEn: new Date() } }));
      await expect(servicio.verificarCorreo('x'.repeat(30))).resolves.toHaveProperty('mensaje');
      expect(tx.usuario.update).not.toHaveBeenCalled();
    });
  });

  describe('reenviarVerificacion', () => {
    it('responde lo mismo exista o no la cuenta, y solo envía a cuentas sin verificar', async () => {
      const { prisma, correo, servicio } = crear();
      await expect(servicio.reenviarVerificacion('nadie@correo.example')).resolves.toEqual({ mensaje: MENSAJE_REVISA_CORREO });
      expect(correo.enviar).not.toHaveBeenCalled();

      prisma.usuario.findUnique.mockResolvedValueOnce({ id: 'u1', nombres: 'Ana', correoVerificadoEn: null, estado: 'activo' } as never);
      await expect(servicio.reenviarVerificacion('ana@correo.example')).resolves.toEqual({ mensaje: MENSAJE_REVISA_CORREO });
      // Invalida los enlaces anteriores antes de crear el nuevo.
      expect(prisma.tokenCuenta.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { usuarioId: 'u1', tipo: 'verificacion_correo', usadoEn: null } }),
      );
      expect(correo.enviar).toHaveBeenCalledTimes(1);
    });
  });
});
