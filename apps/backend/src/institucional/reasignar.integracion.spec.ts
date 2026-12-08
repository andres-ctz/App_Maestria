import { randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProgramasService } from './programas.service.js';

/** Reasignar coordinador (D-429) contra la base local, solo con PRUEBAS_BD=true. La auditoría es inalterable y se conserva; los usuarios quedan inactivos. */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Reasignar coordinador (base local)', () => {
  let prisma: PrismaService;
  let servicio: ProgramasService;
  let admin: { id: string; direccionIp: string };
  const sufijo = randomBytes(4).toString('hex');
  const base = { facultad: '', programa: '' };
  const usuarios: string[] = [];

  const usuario = async (clave: string, numero: number, rol: 'coordinador' | 'tutor') => {
    const correo = `${clave}.reasignar@correo.example`;
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: { tipoIdentificacion: 'cedula', numeroIdentificacion: `99000302${String(numero).padStart(2, '0')}`, nombres: clave, apellidos: 'Pruebas de reasignación', correo, telefono: '+593990000105', roles: { create: [{ rol }] } },
      update: { estado: 'activo' },
      select: { id: true },
    });
    usuarios.push(u.id);
    return u.id;
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    servicio = new ProgramasService(prisma, new AuditoriaService(prisma));
    admin = { id: (await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } })).id, direccionIp: '::1' };
    base.facultad = (await prisma.facultad.create({ data: { codigo: `ZR${sufijo}`, nombre: 'Facultad de integración (reasignar)' }, select: { id: true } })).id;
    base.programa = (await prisma.programa.create({ data: { codigo: `ZR${sufijo}`, nombre: 'Programa (reasignar)', facultadId: base.facultad, modalidad: 'virtual' }, select: { id: true } })).id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.asignacionCoordinador.deleteMany({ where: { programaId: base.programa } }).catch(() => undefined);
    await prisma.usuario.updateMany({ where: { id: { in: usuarios } }, data: { estado: 'inactivo' } }).catch(() => undefined);
    await prisma.programa.deleteMany({ where: { id: base.programa } }).catch(() => undefined);
    await prisma.facultad.deleteMany({ where: { id: base.facultad } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it('finaliza la vigente y crea la nueva con auditoría; rechaza repetir, el mismo coordinador, roles ajenos y cuentas inactivas', async () => {
    const a = await usuario('coordinadora-a', 1, 'coordinador');
    const b = await usuario('coordinadora-b', 2, 'coordinador');
    const c = await usuario('coordinadora-c', 3, 'coordinador');
    const tutor = await usuario('tutor', 4, 'tutor');
    await servicio.asignarCoordinador(admin, base.programa, a);
    const vigente = await prisma.asignacionCoordinador.findFirstOrThrow({ where: { programaId: base.programa, coordinadorId: a, estado: 'activa' } });

    await expect(servicio.reasignarCoordinador(admin, vigente.id, a, 'Relevo')).rejects.toMatchObject({ response: { error: 'mismo-coordinador' } });
    await expect(servicio.reasignarCoordinador(admin, vigente.id, b, '  ')).rejects.toMatchObject({ response: { error: 'motivo-obligatorio' } });
    await prisma.programa.update({ where: { id: base.programa }, data: { estado: 'inactivo' } });
    await expect(servicio.reasignarCoordinador(admin, vigente.id, b, 'Relevo')).rejects.toMatchObject({ response: { error: 'programa-inactivo' } });
    await prisma.programa.update({ where: { id: base.programa }, data: { estado: 'activo' } });
    await expect(servicio.reasignarCoordinador(admin, vigente.id, tutor, 'Relevo')).rejects.toMatchObject({ response: { error: 'sin-rol-coordinador' } });
    await prisma.usuario.update({ where: { id: c }, data: { estado: 'inactivo' } });
    await expect(servicio.reasignarCoordinador(admin, vigente.id, c, 'Relevo')).rejects.toMatchObject({ response: { error: 'cuenta-inactiva' } });
    expect((await prisma.asignacionCoordinador.findUniqueOrThrow({ where: { id: vigente.id } })).estado).toBe('activa');

    const r = await servicio.reasignarCoordinador(admin, vigente.id, b, 'Relevo de la coordinación');
    expect(r.anterior).toMatchObject({ id: vigente.id, estado: 'finalizada', coordinador: { id: a } });
    expect(r.anterior.fechaFin).not.toBeNull();
    expect(r.nueva).toMatchObject({ estado: 'activa', coordinador: { id: b }, motivo: 'Relevo de la coordinación', fechaFin: null });
    const evento = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'programa.coordinador_reasignado', recursoId: r.nueva.id } });
    expect(evento).toMatchObject({ actorId: admin.id, motivo: 'Relevo de la coordinación' });
    expect(evento.valorAnterior).toMatchObject({ asignacionId: vigente.id, coordinadorId: a });
    expect(evento.valorNuevo).toMatchObject({ asignacionId: r.nueva.id, coordinadorId: b });

    // La asignación ya finalizada no se reasigna otra vez, y la nueva no se puede repetir en un coordinador que ya está vigente.
    await expect(servicio.reasignarCoordinador(admin, vigente.id, c, 'Relevo')).rejects.toMatchObject({ response: { error: 'asignacion-no-vigente' } });
    await prisma.usuario.update({ where: { id: c }, data: { estado: 'activo' } });
    await servicio.asignarCoordinador(admin, base.programa, c);
    await expect(servicio.reasignarCoordinador(admin, r.nueva.id, c, 'Relevo')).rejects.toMatchObject({ response: { error: 'ya-asignado' } });
    expect((await prisma.asignacionCoordinador.findUniqueOrThrow({ where: { id: r.nueva.id } })).estado).toBe('activa');
  });
});
