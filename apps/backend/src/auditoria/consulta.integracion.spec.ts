import { randomBytes } from 'node:crypto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { ProgramasService } from '../institucional/programas.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditoriaService } from './auditoria.service.js';
import { AuditoriaConsultaService } from './consulta.service.js';

/**
 * Consulta de la auditoría contra la base local (solo con PRUEBAS_BD=true):
 *   PRUEBAS_BD=true pnpm test -- auditoria/consulta.integracion
 * La auditoría es inalterable y bloquea borrar a los actores (FK): los eventos se insertan con usuarios de la siembra y permanecen.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Consulta de auditoría (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let consulta: AuditoriaConsultaService;
  let programas: ProgramasService;
  let adminId: string;
  let coordId: string;
  const sufijo = randomBytes(4).toString('hex');
  const R = `m16c-${sufijo}`;
  const ids = { facultad: '', a: '', b: '', asignacion: '' };
  const e: Record<string, string> = {};

  const insertar = async (clave: string, datos: { programaId: string | null; creadoEn?: Date; accion?: string; recurso?: string; actorId?: string | null }) => {
    const fila = await prisma.auditoria.create({
      data: {
        actorId: datos.actorId === undefined ? adminId : datos.actorId,
        accion: datos.accion ?? 'curso.editado',
        recurso: datos.recurso ?? 'curso',
        recursoId: R,
        direccionIp: '203.0.113.9',
        agenteUsuario: 'Navegador-de-prueba/1.0',
        valorNuevo: { campo: 'valor' },
        motivo: clave,
        programaId: datos.programaId,
        creadoEn: datos.creadoEn,
      },
      select: { id: true },
    });
    e[clave] = fila.id;
    return fila.id;
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    consulta = new AuditoriaConsultaService(prisma);
    programas = new ProgramasService(prisma, new AuditoriaService(prisma));
    adminId = (await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } })).id;
    coordId = (await prisma.usuario.findFirstOrThrow({ where: { correo: 'mherrera@posgrado.example' }, select: { id: true } })).id;
    const facultad = await prisma.facultad.create({ data: { codigo: `ZC${sufijo}`, nombre: 'Facultad de consulta' }, select: { id: true } });
    ids.facultad = facultad.id;
    const crear = async (codigo: string) => (await prisma.programa.create({ data: { codigo, nombre: `Programa ${codigo}`, facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } })).id;
    ids.a = await crear(`ZCA${sufijo}`);
    ids.b = await crear(`ZCB${sufijo}`);
    ids.asignacion = (await prisma.asignacionCoordinador.create({ data: { coordinadorId: coordId, programaId: ids.a, asignadoPorId: adminId }, select: { id: true } })).id;

    const T0 = new Date('2031-03-10T15:00:00.000Z');
    // Cinco eventos con la misma fecha exacta y dos con fechas distintas, todos del programa A.
    for (let i = 0; i < 5; i += 1) await insertar(`igual${i}`, { programaId: ids.a, creadoEn: T0 });
    await insertar('antes', { programaId: ids.a, creadoEn: new Date('2031-03-09T15:00:00.000Z') });
    await insertar('despues', { programaId: ids.a, creadoEn: new Date('2031-03-11T15:00:00.000Z') });
    // Borde del día de Guayaquil (UTC-5): 05/03 23:59:59.999 local y 06/03 00:00 local.
    await insertar('fin05', { programaId: ids.a, creadoEn: new Date('2031-03-06T04:59:59.999Z') });
    await insertar('ini06', { programaId: ids.a, creadoEn: new Date('2031-03-06T05:00:00.000Z') });
    await insertar('otroPrograma', { programaId: ids.b, creadoEn: T0 });
    await insertar('sinPrograma', { programaId: null, creadoEn: T0, actorId: null, recurso: 'usuario', accion: 'usuario.creado' });
    await insertar('plan', { programaId: ids.a, creadoEn: T0, recurso: 'plan_calificacion', accion: 'plan.plantilla_asignada' });
    await insertar('cierre', { programaId: ids.a, creadoEn: T0, recurso: 'cierre_calificacion', accion: 'calificaciones.cerradas' });
    await insertar('coordActor', { programaId: ids.a, creadoEn: T0, actorId: coordId });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.asignacionCoordinador.deleteMany({ where: { id: ids.asignacion } });
    await prisma.programa.deleteMany({ where: { id: { in: [ids.a, ids.b] } } });
    await prisma.facultad.deleteMany({ where: { id: ids.facultad } });
    await prisma.$disconnect();
  });

  const todos = async (alcance: string[] | undefined, filtros: Record<string, unknown> = {}) => {
    const salida: string[] = [];
    let cursor: string | undefined;
    do {
      const r = await consulta.listar(alcance, { recursoId: R, tamano: 3, ...filtros, cursor } as never);
      salida.push(...r.eventos.map((x) => x.id));
      cursor = r.siguiente ?? undefined;
    } while (cursor);
    return salida;
  };
  const claves = (lista: string[]) => Object.entries(e).filter(([, id]) => lista.includes(id)).map(([k]) => k).sort();

  it('administración ve todo, con IP y agente, y el actor, el programa y las etiquetas', async () => {
    const r = await consulta.listar(undefined, { recursoId: R, programaId: ids.a, tamano: 100 } as never);
    expect(r.siguiente).toBeNull();
    const ev = r.eventos.find((x) => x.id === e.igual0)!;
    expect(ev).toMatchObject({
      accion: 'curso.editado',
      recurso: 'curso',
      recursoEtiqueta: 'Curso',
      recursoId: R,
      direccionIp: '203.0.113.9',
      agenteUsuario: 'Navegador-de-prueba/1.0',
      actor: { id: adminId, correo: 'rsalazar@posgrado.example' },
      programa: { id: ids.a, codigo: `ZCA${sufijo}` },
      fecha: { iso: '2031-03-10T15:00:00.000Z', texto: '10/03/2031 10:00' },
    });
    expect(ev.actor?.nombre).toContain('Salazar');
    const sistema = (await consulta.listar(undefined, { recursoId: R, origen: 'sistema' } as never)).eventos;
    expect(sistema.map((x) => x.id)).toEqual([e.sinPrograma]);
    expect(sistema[0]!.actor).toBeNull();
    expect(sistema[0]!.programa).toBeNull();
    const detalle = await consulta.detalle(undefined, e.sinPrograma!);
    expect(detalle).toMatchObject({ valorNuevo: { campo: 'valor' }, valorAnterior: null, direccionIp: '203.0.113.9' });
    expect(claves(await todos(undefined))).toHaveLength(Object.keys(e).length);
  });

  it('el coordinador ve solo sus programas, sin programa nulo ni calificaciones, y sin IP ni agente', async () => {
    const alcance = await programas.programasDeCoordinador(coordId);
    expect(alcance).toContain(ids.a);
    const vistos = claves(await todos(alcance));
    expect(vistos).not.toContain('otroPrograma');
    expect(vistos).not.toContain('sinPrograma');
    expect(vistos).not.toContain('plan');
    expect(vistos).not.toContain('cierre');
    expect(vistos).toEqual(expect.arrayContaining(['igual0', 'antes', 'despues', 'coordActor']));
    const r = await consulta.listar(alcance, { recursoId: R, tamano: 100 } as never);
    for (const ev of r.eventos) {
      expect(ev).not.toHaveProperty('direccionIp');
      expect(ev).not.toHaveProperty('agenteUsuario');
    }
    const detalle = await consulta.detalle(alcance, e.igual0!);
    expect(detalle).not.toHaveProperty('direccionIp');
    expect(detalle).not.toHaveProperty('agenteUsuario');
    expect(detalle.valorNuevo).toEqual({ campo: 'valor' });
  });

  it('programaId ajeno da lista vacía; el detalle ajeno, nulo o de calificaciones da 404', async () => {
    const alcance = await programas.programasDeCoordinador(coordId);
    expect((await consulta.listar(alcance, { recursoId: R, programaId: ids.b } as never)).eventos).toEqual([]);
    for (const clave of ['otroPrograma', 'sinPrograma', 'plan', 'cierre']) {
      await expect(consulta.detalle(alcance, e[clave]!)).rejects.toBeInstanceOf(NotFoundException);
    }
    await expect(consulta.detalle(undefined, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
    // Un coordinador sin asignaciones no ve nada.
    expect((await consulta.listar([], { recursoId: R } as never)).eventos).toEqual([]);
    // Filtrar por recurso o acción restringidos tampoco los revela.
    expect((await consulta.listar(alcance, { recursoId: R, recurso: 'plan_calificacion' } as never)).eventos).toEqual([]);
    expect((await consulta.listar(alcance, { recursoId: R, categoria: 'cierres' } as never)).eventos).toEqual([]);
  });

  it('el cursor es estable: sin duplicados ni saltos aunque haya fechas iguales', async () => {
    const lista = await todos(undefined);
    expect(new Set(lista).size).toBe(lista.length);
    const completa = (await consulta.listar(undefined, { recursoId: R, tamano: 100 } as never)).eventos.map((x) => x.id);
    expect(lista).toEqual(completa);
    const filas = await prisma.auditoria.findMany({ where: { recursoId: R }, orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }], select: { id: true } });
    expect(lista).toEqual(filas.map((f) => f.id));
    const primera = await consulta.listar(undefined, { recursoId: R, tamano: 3 } as never);
    expect(primera.eventos).toHaveLength(3);
    expect(primera.siguiente).not.toBeNull();
  });

  it('cursor inválido o fechas incoherentes dan 400', async () => {
    await expect(consulta.listar(undefined, { cursor: 'basura' } as never)).rejects.toBeInstanceOf(BadRequestException);
    await expect(consulta.listar(undefined, { desde: '2031-02-31' } as never)).rejects.toBeInstanceOf(BadRequestException);
    await expect(consulta.listar(undefined, { desde: '2031-03-10', hasta: '2031-03-09' } as never)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('desde y hasta respetan el día de Guayaquil, con hasta inclusivo', async () => {
    const base = { recursoId: R, programaId: ids.a, tamano: 100 };
    const hasta05 = claves((await consulta.listar(undefined, { ...base, hasta: '2031-03-05' } as never)).eventos.map((x) => x.id));
    expect(hasta05).toContain('fin05');
    expect(hasta05).not.toContain('ini06');
    const desde06 = claves((await consulta.listar(undefined, { ...base, desde: '2031-03-06' } as never)).eventos.map((x) => x.id));
    expect(desde06).toContain('ini06');
    expect(desde06).not.toContain('fin05');
    const dia06 = claves((await consulta.listar(undefined, { ...base, desde: '2031-03-06', hasta: '2031-03-06' } as never)).eventos.map((x) => x.id));
    expect(dia06).toEqual(['ini06']);
  });

  it('filtra por correo exacto sin distinguir mayúsculas; un correo inexistente da vacío', async () => {
    const r = await consulta.listar(undefined, { recursoId: R, actor: 'MHerrera@Posgrado.Example' } as never);
    expect(r.eventos.map((x) => x.id)).toEqual([e.coordActor]);
    expect((await consulta.listar(undefined, { recursoId: R, actor: 'nadie@posgrado.example' } as never)).eventos).toEqual([]);
    expect((await consulta.listar(undefined, { recursoId: R, actor: 'herrera' } as never)).eventos).toEqual([]);
  });

  it('filtra por categoría y acción', async () => {
    const porCategoria = await consulta.listar(undefined, { recursoId: R, categoria: 'cierres' } as never);
    expect(porCategoria.eventos.map((x) => x.id)).toEqual([e.cierre]);
    const incoherente = await consulta.listar(undefined, { recursoId: R, categoria: 'cierres', accion: 'curso.editado' } as never);
    expect(incoherente.eventos).toEqual([]);
  });

  it('consultar no crea eventos de auditoría (D-338)', async () => {
    const antes = await prisma.auditoria.count();
    await consulta.listar(undefined, { recursoId: R } as never);
    await consulta.detalle(undefined, e.igual0!);
    consulta.catalogo(undefined);
    expect(await prisma.auditoria.count()).toBe(antes);
  });
});
