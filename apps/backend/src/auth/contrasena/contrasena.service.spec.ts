import { BadRequestException } from '@nestjs/common';
import type { AuditoriaService } from '../../auditoria/auditoria.service.js';
import type { CorreoService } from '../../correo/correo.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { hashToken, verificarContrasena } from '../credenciales.js';
import type { TokensCuentaService } from '../tokens-cuenta.service.js';
import { ContrasenaService, MENSAJE_RECUPERACION } from './contrasena.service.js';

const jest = import.meta.jest;

function crear() {
  const tx = {
    tokenCuenta: { update: jest.fn() },
    usuario: { update: jest.fn() },
    sesion: { updateMany: jest.fn(async () => ({ count: 2 })) },
  };
  const prisma = {
    usuario: { findUnique: jest.fn() },
    tokenCuenta: { findUnique: jest.fn() },
    $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const tokens = {
    emitir: jest.fn(async () => 'token-recuperacion'),
    enlaceNuevaContrasena: (t: string) => `http://localhost:3000/nueva-contrasena?token=${t}`,
  };
  const correo = { enviar: jest.fn(async () => true) };
  const auditoria = { registrar: jest.fn() };
  const servicio = new ContrasenaService(
    prisma as unknown as PrismaService,
    tokens as unknown as TokensCuentaService,
    correo as unknown as CorreoService,
    auditoria as unknown as AuditoriaService,
  );
  return { prisma, tx, tokens, correo, auditoria, servicio };
}

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof BadRequestException) return (e.getResponse() as { error: string }).error;
    throw e;
  }
  throw new Error('Se esperaba un error');
}

const token = (extra: Record<string, unknown> = {}, usuario: Record<string, unknown> = {}) => ({
  id: 't1',
  tipo: 'recuperacion_contrasena',
  usadoEn: null,
  expiraEn: new Date(Date.now() + 60_000),
  usuario: { id: 'u1', estado: 'activo', protegida: false, correoVerificadoEn: new Date(), ...usuario },
  ...extra,
});

describe('ContrasenaService', () => {
  describe('solicitarRecuperacion', () => {
    it('envía el enlace a cuentas activas y responde lo mismo si el correo no existe', async () => {
      const { prisma, tokens, correo, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValueOnce({ id: 'u1', nombres: 'Lucía', estado: 'activo', protegida: false });
      await expect(servicio.solicitarRecuperacion(' LQuishpe@Posgrado.example ')).resolves.toEqual({ mensaje: MENSAJE_RECUPERACION });
      expect(tokens.emitir).toHaveBeenCalledWith('u1', 'recuperacion_contrasena', 60 * 60_000);
      expect((correo.enviar.mock.calls[0] as unknown as [{ para: string; asunto: string }])[0]).toMatchObject({
        para: 'lquishpe@posgrado.example',
        asunto: 'Restablece tu contraseña',
      });

      prisma.usuario.findUnique.mockResolvedValueOnce(null);
      await expect(servicio.solicitarRecuperacion('nadie@correo.example')).resolves.toEqual({ mensaje: MENSAJE_RECUPERACION });
      expect(correo.enviar).toHaveBeenCalledTimes(1);
    });

    it('no envía nada a cuentas protegidas (§2.9) ni desactivadas', async () => {
      const { prisma, correo, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValueOnce({ id: 'u1', nombres: 'R', estado: 'activo', protegida: true });
      await servicio.solicitarRecuperacion('rsalazar@posgrado.example');
      prisma.usuario.findUnique.mockResolvedValueOnce({ id: 'u2', nombres: 'C', estado: 'inactivo', protegida: false });
      await servicio.solicitarRecuperacion('cbenitez@posgrado.example');
      expect(correo.enviar).not.toHaveBeenCalled();
    });
  });

  describe('establecer', () => {
    it('recuperación: guarda el hash Argon2id, usa el token, cierra las sesiones y lo audita', async () => {
      const { prisma, tx, auditoria, servicio } = crear();
      prisma.tokenCuenta.findUnique.mockResolvedValue(token());

      const r = await servicio.establecer('t'.repeat(43), 'Nueva2026x');

      expect(prisma.tokenCuenta.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { tokenHash: hashToken('t'.repeat(43)) } }));
      const datos = (tx.usuario.update.mock.calls[0] as unknown as [{ data: { contrasenaHash: string } }])[0].data;
      await expect(verificarContrasena(datos.contrasenaHash, 'Nueva2026x')).resolves.toBe(true);
      expect(datos).not.toHaveProperty('correoVerificadoEn');
      expect(tx.tokenCuenta.update).toHaveBeenCalled();
      expect(tx.sesion.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { usuarioId: 'u1', revocadaEn: null } }));
      expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'usuario.contrasena_restablecida' }), tx);
      expect(r.mensaje).toMatch(/se cerraron las sesiones/);
    });

    it('activación: además confirma el correo de la cuenta institucional', async () => {
      const { prisma, tx, auditoria, servicio } = crear();
      prisma.tokenCuenta.findUnique.mockResolvedValue(token({ tipo: 'establecer_contrasena' }, { correoVerificadoEn: null }));
      const r = await servicio.establecer('t'.repeat(43), 'Nueva2026x');
      const datos = (tx.usuario.update.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
      expect(datos.correoVerificadoEn).toBeInstanceOf(Date);
      expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'usuario.contrasena_establecida' }), tx);
      expect(r.mensaje).toMatch(/activada/);
    });

    it('rechaza enlaces inválidos, usados, vencidos, de otro tipo, de cuentas desactivadas o protegidas', async () => {
      const { prisma, servicio } = crear();
      const casos: [unknown, string][] = [
        [null, 'token-invalido'],
        [token({ tipo: 'verificacion_correo' }), 'token-invalido'],
        [token({ usadoEn: new Date() }), 'token-invalido'],
        [token({}, { estado: 'inactivo' }), 'token-invalido'],
        [token({}, { protegida: true }), 'token-invalido'],
        [token({ expiraEn: new Date(Date.now() - 1000) }), 'token-expirado'],
      ];
      for (const [registro, esperado] of casos) {
        prisma.tokenCuenta.findUnique.mockResolvedValueOnce(registro);
        await expect(codigo(servicio.establecer('t'.repeat(43), 'Nueva2026x'))).resolves.toBe(esperado);
      }
    });

    it('exige la política de contraseñas', async () => {
      const { prisma, tx, servicio } = crear();
      prisma.tokenCuenta.findUnique.mockResolvedValue(token());
      await expect(codigo(servicio.establecer('t'.repeat(43), 'debil'))).resolves.toBe('contrasena-debil');
      expect(tx.usuario.update).not.toHaveBeenCalled();
    });
  });
});
