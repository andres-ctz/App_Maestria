import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { TokensCuentaService } from '../auth/tokens-cuenta.service.js';
import type { CorreoService } from '../correo/correo.service.js';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { UsuariosService } from './usuarios.service.js';

const jest = import.meta.jest;

function fila(extra: Record<string, unknown> = {}) {
  return {
    id: 'u2',
    tipoIdentificacion: 'cedula',
    numeroIdentificacion: '9900000006',
    nombres: 'Lucía',
    apellidos: 'Quishpe',
    correo: 'lquishpe@posgrado.example',
    telefono: '+593990000006',
    estado: 'activo',
    protegida: false,
    correoVerificadoEn: new Date('2026-11-30T10:00:00Z'),
    contrasenaHash: '$argon2id$...',
    ultimoAccesoEn: null,
    creadoEn: new Date('2026-11-30T10:00:00Z'),
    roles: [{ rol: 'tutor' }],
    ...extra,
  };
}

function crear() {
  const tx = {
    usuario: { update: jest.fn(), create: jest.fn(async () => ({ id: 'nuevo' })) },
    usuarioRol: { deleteMany: jest.fn(), createMany: jest.fn() },
    sesion: { updateMany: jest.fn(async () => ({ count: 2 })) },
    asignacionTutor: { findMany: jest.fn(async () => [] as unknown[]), updateMany: jest.fn(async () => ({ count: 1 })) },
    $queryRaw: jest.fn(),
  };
  const prisma = {
    usuario: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    $transaction: jest.fn(async (arg: unknown) =>
      typeof arg === 'function' ? (arg as (t: typeof tx) => Promise<unknown>)(tx) : Promise.all(arg as unknown[]),
    ),
  };
  const auditoria = { registrar: jest.fn() };
  const tokens = {
    emitir: jest.fn(async () => 'token-de-activacion'),
    enlaceNuevaContrasena: (t: string) => `http://localhost:3000/nueva-contrasena?token=${t}`,
  };
  const correo = { enviar: jest.fn(async () => true) };
  const servicio = new UsuariosService(
    prisma as unknown as PrismaService,
    auditoria as unknown as AuditoriaService,
    tokens as unknown as TokensCuentaService,
    correo as unknown as CorreoService,
  );
  return { prisma, tx, auditoria, tokens, correo, servicio };
}

const admin = { id: 'u-admin', direccionIp: '::1' };

async function error(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof ConflictException || e instanceof NotFoundException || e instanceof BadRequestException) {
      return (e.getResponse() as { error: string }).error;
    }
    throw e;
  }
  throw new Error('Se esperaba un error');
}

describe('UsuariosService', () => {
  it('lista con filtros, orden estable y sin datos sensibles', async () => {
    const { prisma, servicio } = crear();
    prisma.usuario.findMany.mockResolvedValue([fila({ roles: [{ rol: 'tutor' }, { rol: 'coordinador' }] })]);
    prisma.usuario.count.mockResolvedValue(1);

    const r = await servicio.listar({ busqueda: ' Quish ', rol: 'tutor', estado: 'activo', pagina: 2, tamano: 10 });

    const args = prisma.usuario.findMany.mock.calls[0][0] as { where: Record<string, unknown>; skip: number; take: number };
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(args.where).toMatchObject({ estado: 'activo', roles: { some: { rol: 'tutor' } } });
    expect(r.total).toBe(1);
    expect(r.usuarios[0].roles).toEqual(['coordinador', 'tutor']);
    expect(r.usuarios[0]).not.toHaveProperty('contrasenaHash');
    expect(r.usuarios[0].correoVerificado).toBe(true);
  });

  describe('actualizarRoles', () => {
    it('añade y quita solo lo necesario y lo audita en la misma transacción', async () => {
      const { prisma, tx, auditoria, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValue(fila());

      await servicio.actualizarRoles(admin, 'u2', ['coordinador']);

      expect(tx.usuarioRol.deleteMany).toHaveBeenCalledWith({ where: { usuarioId: 'u2', rol: { in: ['tutor'] } } });
      expect(tx.usuarioRol.createMany).toHaveBeenCalledWith({
        data: [{ usuarioId: 'u2', rol: 'coordinador', asignadoPorId: 'u-admin' }],
      });
      expect(auditoria.registrar).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 'u-admin',
          accion: 'usuario.roles_actualizados',
          valorAnterior: { roles: ['tutor'] },
          valorNuevo: { roles: ['coordinador'] },
        }),
        tx,
      );
    });

    it('D-092: al quitar el rol tutor finaliza sus asignaciones vigentes con motivo y auditoría, antes de quitar el rol', async () => {
      const { prisma, tx, auditoria, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValue(fila());
      tx.asignacionTutor.findMany.mockResolvedValue([{ id: 'at1', estado: 'suspendida', tutorId: 'u2', cursoId: 'k1', asignaturaId: 'a1' }]);

      await servicio.actualizarRoles(admin, 'u2', ['coordinador']);

      expect(tx.$queryRaw).toHaveBeenCalled();
      expect(tx.asignacionTutor.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'at1', estado: { in: ['activa', 'suspendida'] } }, data: expect.objectContaining({ estado: 'finalizada', motivo: 'Se retiró el rol de tutor' }) }),
      );
      expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'asignacion_tutor.finalizada', recursoId: 'at1' }), tx);
      expect(tx.asignacionTutor.updateMany.mock.invocationCallOrder[0]).toBeLessThan(tx.usuarioRol.deleteMany.mock.invocationCallOrder[0]!);
    });

    it('si no se quita el rol tutor no toca las asignaciones', async () => {
      const { prisma, tx, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValue(fila());
      await servicio.actualizarRoles(admin, 'u2', ['tutor', 'coordinador']);
      expect(tx.asignacionTutor.findMany).not.toHaveBeenCalled();
    });

    it('no escribe nada si los roles no cambian', async () => {
      const { prisma, auditoria, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValue(fila());
      await servicio.actualizarRoles(admin, 'u2', ['tutor']);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(auditoria.registrar).not.toHaveBeenCalled();
    });

    it('una cuenta protegida conserva el rol de administrador (§2.9)', async () => {
      const { prisma, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValue(fila({ protegida: true, roles: [{ rol: 'administrador' }] }));
      await expect(error(servicio.actualizarRoles(admin, 'u2', ['tutor']))).resolves.toBe('cuenta-protegida');
      // Añadir otro rol sin quitar el de administrador sí se permite.
      await expect(servicio.actualizarRoles(admin, 'u2', ['administrador', 'tutor'])).resolves.toBeDefined();
    });

    it('el administrador no puede quitarse su propio rol de administrador', async () => {
      const { prisma, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValue(fila({ id: 'u-admin', roles: [{ rol: 'administrador' }] }));
      await expect(error(servicio.actualizarRoles(admin, 'u-admin', ['tutor']))).resolves.toBe('propia-cuenta');
    });

    it('responde 404 si la cuenta no existe', async () => {
      const { prisma, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValue(null);
      await expect(error(servicio.actualizarRoles(admin, 'nadie', ['tutor']))).resolves.toBe('no-encontrado');
    });
  });

  describe('desactivar y reactivar', () => {
    it('desactiva, revoca todas las sesiones y audita con el motivo', async () => {
      const { prisma, tx, auditoria, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValue(fila());

      await servicio.desactivar(admin, 'u2', '  Fin de contrato  ');

      expect(tx.usuario.update).toHaveBeenCalledWith({ where: { id: 'u2' }, data: { estado: 'inactivo' } });
      expect(tx.sesion.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { usuarioId: 'u2', revocadaEn: null } }),
      );
      expect(auditoria.registrar).toHaveBeenCalledWith(
        expect.objectContaining({
          accion: 'usuario.desactivado',
          motivo: 'Fin de contrato',
          valorNuevo: { estado: 'inactivo', sesionesRevocadas: 2 },
        }),
        tx,
      );
    });

    it('no desactiva cuentas protegidas ni la propia', async () => {
      const { prisma, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValueOnce(fila({ protegida: true }));
      await expect(error(servicio.desactivar(admin, 'u2'))).resolves.toBe('cuenta-protegida');
      prisma.usuario.findUnique.mockResolvedValueOnce(fila({ id: 'u-admin' }));
      await expect(error(servicio.desactivar(admin, 'u-admin'))).resolves.toBe('propia-cuenta');
    });

    it('desactivar una cuenta ya inactiva o reactivar una activa no hace nada', async () => {
      const { prisma, auditoria, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValueOnce(fila({ estado: 'inactivo' }));
      await servicio.desactivar(admin, 'u2');
      prisma.usuario.findUnique.mockResolvedValueOnce(fila());
      await servicio.reactivar(admin, 'u2');
      expect(auditoria.registrar).not.toHaveBeenCalled();
    });

    it('una cuenta anonimizada no se reactiva (D-405, D-411)', async () => {
      const { prisma, tx, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValue(fila({ estado: 'inactivo', anonimizadoEn: new Date('2026-12-07T10:00:00Z') }));
      await expect(error(servicio.reactivar(admin, 'u2'))).resolves.toBe('cuenta-anonimizada');
      expect(tx.usuario.update).not.toHaveBeenCalled();
    });

    it('reactiva y lo audita', async () => {
      const { prisma, tx, auditoria, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValue(fila({ estado: 'inactivo' }));
      await servicio.reactivar(admin, 'u2');
      expect(tx.usuario.update).toHaveBeenCalledWith({ where: { id: 'u2' }, data: { estado: 'activo' } });
      expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'usuario.reactivado' }), tx);
    });
  });

  describe('alta institucional', () => {
    const nueva = {
      tipoIdentificacion: 'cedula' as const,
      numeroIdentificacion: '9900000020',
      nombres: ' Paola ',
      apellidos: 'Cárdenas',
      correo: 'PCardenas@Posgrado.example',
      telefono: '+593990000020',
      roles: ['tutor', 'coordinador'] as ('tutor' | 'coordinador')[],
    };

    it('crea la cuenta sin contraseña, con roles asignados por el administrador, la audita y envía la activación', async () => {
      const { prisma, tx, auditoria, tokens, correo, servicio } = crear();
      prisma.usuario.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(fila({ id: 'nuevo', contrasenaHash: null }));

      const r = await servicio.crear(admin, nueva);

      const datos = (tx.usuario.create.mock.calls[0] as unknown as [{ data: Record<string, any> }])[0].data;
      expect(datos).toMatchObject({ correo: 'pcardenas@posgrado.example', nombres: 'Paola' });
      expect(datos).not.toHaveProperty('contrasenaHash');
      expect(datos).not.toHaveProperty('protegida');
      expect(datos.roles.create).toEqual([
        { rol: 'coordinador', asignadoPorId: 'u-admin' },
        { rol: 'tutor', asignadoPorId: 'u-admin' },
      ]);
      expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'usuario.creado' }), tx);
      expect(tokens.emitir).toHaveBeenCalledWith('nuevo', 'establecer_contrasena', 72 * 3_600_000);
      expect((correo.enviar.mock.calls[0] as unknown as [{ asunto: string; texto: string }])[0]).toMatchObject({
        asunto: 'Activa tu cuenta institucional',
        texto: expect.stringContaining('/nueva-contrasena?token=token-de-activacion'),
      });
      expect(r.activacionPendiente).toBe(true);
    });

    it('rechaza correos o identificaciones ya registrados y cédulas inválidas', async () => {
      const { prisma, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValueOnce({ id: 'x' } as never).mockResolvedValueOnce(null);
      await expect(error(servicio.crear(admin, nueva))).resolves.toBe('correo-registrado');
      prisma.usuario.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'x' } as never);
      await expect(error(servicio.crear(admin, nueva))).resolves.toBe('identificacion-registrada');
      await expect(error(servicio.crear(admin, { ...nueva, numeroIdentificacion: '123' }))).resolves.toBe('identificacion-invalida');
    });

    it('reenvía la activación solo a cuentas activas sin contraseña', async () => {
      const { prisma, tokens, servicio } = crear();
      prisma.usuario.findUnique.mockResolvedValueOnce(fila({ contrasenaHash: null }));
      await servicio.reenviarActivacion(admin, 'u2');
      expect(tokens.emitir).toHaveBeenCalledTimes(1);

      prisma.usuario.findUnique.mockResolvedValueOnce(fila());
      await expect(error(servicio.reenviarActivacion(admin, 'u2'))).resolves.toBe('ya-activada');
      prisma.usuario.findUnique.mockResolvedValueOnce(fila({ contrasenaHash: null, estado: 'inactivo' }));
      await expect(error(servicio.reenviarActivacion(admin, 'u2'))).resolves.toBe('cuenta-desactivada');
    });
  });

  describe('crearAdministradorInicial (D-428)', () => {
    const datos = { correo: 'a@b.example', nombres: 'A', apellidos: 'B', tipoIdentificacion: 'cedula' as const, numeroIdentificacion: '9900000050', telefono: '', otro: true };

    it.each([[true], [false]])('se niega con dos cuentas protegidas (otro=%s) sin crear nada', async (otro) => {
      const { prisma, tx, servicio } = crear();
      prisma.usuario.count.mockResolvedValue(2);
      await expect(error(servicio.crearAdministradorInicial({ ...datos, otro }))).resolves.toBe('maximo-cuentas-protegidas');
      expect(prisma.usuario.count).toHaveBeenCalledWith({ where: { protegida: true } });
      expect(tx.usuario.create).not.toHaveBeenCalled();
    });
  });
});
