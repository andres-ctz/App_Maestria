import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { AuditoriaService } from '../../auditoria/auditoria.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { MiCuentaService } from './mi-cuenta.service.js';

/**
 * «Mi perfil» (D-425) contra la base local. Solo con PRUEBAS_BD=true.
 * Usa dos cuentas fijas (upsert por correo): la auditoría es inalterable y las cuentas se conservan; los contactos se borran.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Mi cuenta (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let servicio: MiCuentaService;
  let a: { id: string; direccionIp: string };
  let b: { id: string; direccionIp: string };
  const contacto = { nombre: 'Rosa Pérez', parentesco: 'Madre', telefono: '+593990000102', correo: 'Rosa@Familia.example' };

  const cuenta = async (clave: string, numero: string) =>
    (
      await prisma.usuario.upsert({
        where: { correo: `${clave}.mi-cuenta@correo.example` },
        create: {
          tipoIdentificacion: 'cedula',
          numeroIdentificacion: numero,
          nombres: clave,
          apellidos: 'Pruebas de mi cuenta',
          correo: `${clave}.mi-cuenta@correo.example`,
          telefono: '+593990000101',
          roles: { create: [{ rol: 'postulante' }] },
        },
        update: { telefono: '+593990000101', fechaNacimiento: null, direccion: null },
        select: { id: true },
      })
    ).id;

  const eventos = (id: string, accion: string) => prisma.auditoria.findMany({ where: { recurso: 'usuario', recursoId: id, accion }, orderBy: { creadoEn: 'asc' } });

  beforeAll(async () => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    const config = { getOrThrow: () => process.env.DATABASE_URL, get: (_: string, d: string) => d } as unknown as ConfigService;
    prisma = new PrismaService(config);
    servicio = new MiCuentaService(prisma, new AuditoriaService(prisma));
    a = { id: await cuenta('a', '9900011001'), direccionIp: '203.0.113.5' };
    b = { id: await cuenta('b', '9900011002'), direccionIp: '203.0.113.6' };
    await prisma.contactoEmergencia.deleteMany({ where: { usuarioId: { in: [a.id, b.id] } } });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.contactoEmergencia.deleteMany({ where: { usuarioId: { in: [a.id, b.id] } } });
    await prisma.$disconnect();
  });

  it('devuelve la ficha con la forma del contrato y sin contactos al inicio', async () => {
    const r = await servicio.obtener(a.id);
    expect(r.usuario).toEqual({
      id: a.id,
      nombres: 'a',
      apellidos: 'Pruebas de mi cuenta',
      tipoIdentificacion: 'cedula',
      numeroIdentificacion: '9900011001',
      correo: 'a.mi-cuenta@correo.example',
      telefono: '+593990000101',
      fechaNacimiento: null,
      direccion: null,
      protegida: false,
    });
    expect(r.contactos).toEqual([]);
  });

  it('actualiza el perfil, recorta la dirección y audita solo los campos cambiados', async () => {
    const antes = (await eventos(a.id, 'usuario.perfil_actualizado')).length;
    const r = await servicio.actualizarPerfil(a, { telefono: ' +593990000103 ', fechaNacimiento: '1990-05-17', direccion: '  Av. Amazonas 123  ' });
    expect(r.usuario).toMatchObject({ telefono: '+593990000103', fechaNacimiento: '1990-05-17', direccion: 'Av. Amazonas 123' });
    const ev = await eventos(a.id, 'usuario.perfil_actualizado');
    expect(ev).toHaveLength(antes + 1);
    const ultimo = ev.at(-1)!;
    expect(ultimo.actorId).toBe(a.id);
    expect(ultimo.valorNuevo).toEqual({ campos: ['telefono', 'fechaNacimiento', 'direccion'] });
    expect(JSON.stringify(ultimo)).not.toContain('Amazonas');

    // Sin cambios: no se audita. Dirección vacía pasa a null.
    await servicio.actualizarPerfil(a, { telefono: '+593990000103', fechaNacimiento: '1990-05-17', direccion: 'Av. Amazonas 123' });
    expect(await eventos(a.id, 'usuario.perfil_actualizado')).toHaveLength(antes + 1);
    const vacia = await servicio.actualizarPerfil(a, { telefono: '+593990000103', fechaNacimiento: null, direccion: '   ' });
    expect(vacia.usuario).toMatchObject({ fechaNacimiento: null, direccion: null });
    expect((await eventos(a.id, 'usuario.perfil_actualizado')).at(-1)!.valorNuevo).toEqual({ campos: ['fechaNacimiento', 'direccion'] });
  });

  it('rechaza fechas inexistentes o futuras', async () => {
    await expect(servicio.actualizarPerfil(a, { telefono: '+593990000103', fechaNacimiento: '2026-02-31', direccion: null })).rejects.toMatchObject({
      response: { error: 'fecha-invalida' },
    });
    await expect(servicio.actualizarPerfil(a, { telefono: '+593990000103', fechaNacimiento: '2999-01-01', direccion: null })).rejects.toMatchObject({
      response: { error: 'fecha-futura' },
    });
  });

  it('gestiona contactos: crea hasta 3, edita, quita y no toca los ajenos', async () => {
    const c1 = await servicio.crearContacto(a, contacto);
    expect(c1).toMatchObject({ nombre: 'Rosa Pérez', parentesco: 'Madre', telefono: '+593990000102', correo: 'rosa@familia.example' });
    const c2 = await servicio.crearContacto(a, { nombre: 'Luis', telefono: '+593990000104' });
    expect(c2).toMatchObject({ parentesco: null, correo: null });
    await servicio.crearContacto(a, { nombre: 'Marta', telefono: '+593990000105' });
    await expect(servicio.crearContacto(a, { nombre: 'Cuarto', telefono: '+593990000106' })).rejects.toMatchObject({ response: { error: 'maximo-contactos' } });
    expect((await servicio.obtener(a.id)).contactos.map((c) => c.nombre)).toEqual(['Rosa Pérez', 'Luis', 'Marta']);

    const editado = await servicio.actualizarContacto(a, c2.id, { nombre: 'Luis Vera', telefono: '+593990000104', correo: 'luis@familia.example' });
    expect(editado).toMatchObject({ nombre: 'Luis Vera', correo: 'luis@familia.example' });
    const ev = (await eventos(a.id, 'usuario.contacto_emergencia_actualizado')).at(-1)!;
    expect(ev.valorNuevo).toEqual({ contactoId: c2.id, campos: ['nombre', 'correo'] });
    expect(JSON.stringify(ev)).not.toContain('Vera');

    // Contactos ajenos o inexistentes: 404.
    await expect(servicio.actualizarContacto(b, c1.id, contacto)).rejects.toMatchObject({ status: 404 });
    await expect(servicio.quitarContacto(b, c1.id)).rejects.toMatchObject({ status: 404 });
    await expect(servicio.quitarContacto(a, 'no-existe')).rejects.toMatchObject({ status: 404 });
    expect(await prisma.contactoEmergencia.count({ where: { usuarioId: a.id } })).toBe(3);

    await servicio.quitarContacto(a, c1.id);
    expect(await prisma.contactoEmergencia.count({ where: { usuarioId: a.id } })).toBe(2);
    expect(await eventos(a.id, 'usuario.contacto_emergencia_quitado')).not.toHaveLength(0);
    expect(await eventos(a.id, 'usuario.contacto_emergencia_creado')).not.toHaveLength(0);
    // Tras quitar uno se puede crear otro.
    await servicio.crearContacto(a, contacto);
  });
});
