import { randomInt } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { verificarContrasena } from '../auth/credenciales.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ErrorRestablecer, limpiarContrasenaLeida, restablecerContrasenaProtegida } from './restablecer-contrasena-protegida.logica.js';

const jest = import.meta.jest;

describe('restablecerContrasenaProtegida (sin base)', () => {
  const prismaFalso = (cuenta: { id: string; protegida: boolean; correoVerificadoEn?: Date | null } | null) => {
    const tx = { usuario: { update: jest.fn() }, tokenCuenta: { updateMany: jest.fn() }, sesion: { updateMany: jest.fn(async () => ({ count: 2 })) } };
    const prisma = { usuario: { findUnique: jest.fn(async () => cuenta) }, sesion: {}, $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
    return { prisma: prisma as unknown as PrismaService, tx };
  };

  it('quita solo el salto de línea final', () => {
    expect(limpiarContrasenaLeida('Abcdefg1\n')).toBe('Abcdefg1');
    expect(limpiarContrasenaLeida('Abcdefg1\r\n')).toBe('Abcdefg1');
    expect(limpiarContrasenaLeida(' Abc defg1 ')).toBe(' Abc defg1 ');
  });

  it('rechaza una contraseña que no cumple la política sin tocar nada', async () => {
    const { prisma, tx } = prismaFalso({ id: 'u1', protegida: true });
    await expect(restablecerContrasenaProtegida(prisma, 'a@b.example', 'debil')).rejects.toBeInstanceOf(ErrorRestablecer);
    expect(tx.usuario.update).not.toHaveBeenCalled();
  });

  it.each([[null], [{ id: 'u1', protegida: false }]])('si la cuenta no es protegida (%j) no cambia nada', async (cuenta) => {
    const { prisma, tx } = prismaFalso(cuenta);
    await expect(restablecerContrasenaProtegida(prisma, 'a@b.example', 'Abcdefg1')).rejects.toBeInstanceOf(ErrorRestablecer);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.usuario.update).not.toHaveBeenCalled();
  });

  it('guarda un hash Argon2id y revoca las sesiones abiertas', async () => {
    const { prisma, tx } = prismaFalso({ id: 'u1', protegida: true });
    await expect(restablecerContrasenaProtegida(prisma, 'a@b.example', 'Abcdefg1')).resolves.toBe(2);
    const datos = (tx.usuario.update.mock.calls[0] as unknown as [{ data: { contrasenaHash: string } }])[0].data;
    expect(datos.contrasenaHash.startsWith('$argon2id$')).toBe(true);
    expect(tx.sesion.updateMany).toHaveBeenCalledWith({ where: { usuarioId: 'u1', revocadaEn: null }, data: { revocadaEn: expect.any(Date) } });
  });

  it('verifica el correo si no lo estaba y anula los tokens pendientes', async () => {
    const { prisma, tx } = prismaFalso({ id: 'u1', protegida: true, correoVerificadoEn: null });
    await restablecerContrasenaProtegida(prisma, 'a@b.example', 'Abcdefg1');
    const datos = (tx.usuario.update.mock.calls[0] as unknown as [{ data: { correoVerificadoEn?: Date } }])[0].data;
    expect(datos.correoVerificadoEn).toBeInstanceOf(Date);
    expect(tx.tokenCuenta.updateMany).toHaveBeenCalledWith({ where: { usuarioId: 'u1', usadoEn: null }, data: { usadoEn: expect.any(Date) } });
  });

  it('no cambia la verificación de correo si ya estaba verificado', async () => {
    const { prisma, tx } = prismaFalso({ id: 'u1', protegida: true, correoVerificadoEn: new Date() });
    await restablecerContrasenaProtegida(prisma, 'a@b.example', 'Abcdefg1');
    const datos = (tx.usuario.update.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(datos).not.toHaveProperty('correoVerificadoEn');
  });
});

const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('restablecerContrasenaProtegida (PostgreSQL local)', () => {
  let prisma: PrismaService;
  const sufijo = String(randomInt(10_000_000, 99_999_999));
  const ids: string[] = [];

  const crear = async (protegida: boolean) => {
    const u = await prisma.usuario.create({
      data: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99${protegida ? 1 : 2}${sufijo}`.slice(0, 10),
        nombres: 'Prueba',
        apellidos: 'Restablecer',
        correo: `${protegida ? 'prot' : 'norm'}.${sufijo}@posgrado.example`,
        telefono: '+593990000103',
        protegida,
        roles: { create: [{ rol: 'administrador' }] },
      },
      select: { id: true, correo: true },
    });
    ids.push(u.id);
    return u;
  };

  beforeAll(() => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL, get: (_: string, d: string) => d } as unknown as ConfigService);
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.sesion.deleteMany({ where: { usuarioId: { in: ids } } });
    await prisma.usuarioRol.deleteMany({ where: { usuarioId: { in: ids } } });
    await prisma.usuario.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  it('cambia la contraseña de la cuenta protegida, cierra sus sesiones y no deja auditoría; la cuenta no protegida no se toca', async () => {
    const prot = await crear(true);
    const norm = await crear(false);
    const sesion = (usuarioId: string, n: number) =>
      prisma.sesion.create({ data: { usuarioId, tokenHash: `restablecer-${sufijo}-${n}` } });
    await sesion(prot.id, 1);
    await sesion(norm.id, 2);

    await expect(restablecerContrasenaProtegida(prisma, norm.correo, 'Abcdefg1')).rejects.toBeInstanceOf(ErrorRestablecer);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: norm.id } })).contrasenaHash).toBeNull();
    expect(await prisma.sesion.count({ where: { usuarioId: norm.id, revocadaEn: null } })).toBe(1);

    await expect(restablecerContrasenaProtegida(prisma, prot.correo, 'Nueva2026x')).resolves.toBe(1);
    const cuenta = await prisma.usuario.findUniqueOrThrow({ where: { id: prot.id } });
    expect(await verificarContrasena(cuenta.contrasenaHash!, 'Nueva2026x')).toBe(true);
    expect(await prisma.sesion.count({ where: { usuarioId: prot.id, revocadaEn: null } })).toBe(0);
    expect(await prisma.auditoria.count({ where: { recurso: 'usuario', recursoId: prot.id } })).toBe(0);
  });
});
