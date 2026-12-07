import { jest } from '@jest/globals';
import type { PrismaService } from '../prisma/prisma.service.js';
import { conContextoPeticion } from '../comun/contexto-peticion.js';
import { AuditoriaService } from './auditoria.service.js';
import { OMITIDO } from './sanear.js';

function servicio(programaDeConvocatoria: string | null = 'pg1') {
  const create = jest.fn(async (..._a: unknown[]) => ({}));
  const tx = {
    auditoria: { create },
    convocatoria: { findUnique: jest.fn(async () => (programaDeConvocatoria ? { programaId: programaDeConvocatoria } : null)) },
  };
  return { s: new AuditoriaService({ auditoria: { create } } as unknown as PrismaService), tx: tx as never, create, convocatoria: tx.convocatoria };
}

const datosDe = (create: jest.Mock) => (create.mock.calls[0]![0] as { data: Record<string, unknown> }).data;

describe('AuditoriaService.registrar', () => {
  it('toma la IP y el agente del contexto cuando la entrada no los trae (D-329)', async () => {
    const { s, tx, create } = servicio();
    await conContextoPeticion({ direccionIp: '203.0.113.9', agenteUsuario: 'Navegador/1.0' }, () => s.registrar({ actorId: 'u1', accion: 'usuario.creado', recurso: 'usuario', recursoId: 'u2' }, tx));
    expect(datosDe(create)).toMatchObject({ direccionIp: '203.0.113.9', agenteUsuario: 'Navegador/1.0' });
  });

  it('la IP de la entrada manda sobre la del contexto', async () => {
    const { s, tx, create } = servicio();
    await conContextoPeticion({ direccionIp: '203.0.113.9', agenteUsuario: null }, () => s.registrar({ actorId: 'u1', accion: 'usuario.creado', recurso: 'usuario', direccionIp: '198.51.100.1' }, tx));
    expect(datosDe(create)).toMatchObject({ direccionIp: '198.51.100.1', agenteUsuario: null });
  });

  it('sin contexto (proceso del sistema) IP y agente quedan nulos', async () => {
    const { s, tx, create } = servicio();
    await s.registrar({ actorId: null, accion: 'convocatoria.preparacion_automatica', recurso: 'convocatoria', recursoId: 'c1' }, tx);
    expect(datosDe(create)).toMatchObject({ actorId: null, direccionIp: null, agenteUsuario: null });
  });

  it('un evento del sistema (sin actor) no toma IP ni agente del contexto (D-329)', async () => {
    const { s, tx, create } = servicio();
    await conContextoPeticion({ direccionIp: '203.0.113.9', agenteUsuario: 'Navegador/1.0' }, () => s.registrar({ actorId: null, accion: 'convocatoria.preparacion_automatica', recurso: 'convocatoria', recursoId: 'c1' }, tx));
    expect(datosDe(create)).toMatchObject({ actorId: null, direccionIp: null, agenteUsuario: null });
  });

  it('una IP nula explícita se respeta y no se sustituye por la del contexto', async () => {
    const { s, tx, create } = servicio();
    await conContextoPeticion({ direccionIp: '203.0.113.9', agenteUsuario: 'Navegador/1.0' }, () => s.registrar({ actorId: 'u1', accion: 'usuario.creado', recurso: 'usuario', direccionIp: null }, tx));
    expect(datosDe(create)).toMatchObject({ direccionIp: null, agenteUsuario: 'Navegador/1.0' });
  });

  it('el agente se recorta a 512 caracteres', async () => {
    const { s, tx, create } = servicio();
    await conContextoPeticion({ direccionIp: null, agenteUsuario: 'x'.repeat(900) }, () => s.registrar({ actorId: 'u1', accion: 'usuario.creado', recurso: 'usuario' }, tx));
    expect((datosDe(create).agenteUsuario as string).length).toBe(512);
  });

  it('resuelve el programa del recurso en la misma transacción (D-327)', async () => {
    const { s, tx, create, convocatoria } = servicio('pg7');
    await s.registrar({ actorId: 'u1', accion: 'convocatoria.editada', recurso: 'convocatoria', recursoId: 'c1' }, tx);
    expect(convocatoria.findUnique).toHaveBeenCalled();
    expect(datosDe(create).programaId).toBe('pg7');
  });

  it('un programaId explícito evita la búsqueda (recurso borrado en la misma operación) y null lo fuerza a nulo', async () => {
    const { s, tx, create, convocatoria } = servicio('pg7');
    await s.registrar({ actorId: 'u1', accion: 'convocatoria.editada', recurso: 'convocatoria', recursoId: 'c1', programaId: 'pg-previo' }, tx);
    await s.registrar({ actorId: 'u1', accion: 'convocatoria.editada', recurso: 'convocatoria', recursoId: 'c1', programaId: null }, tx);
    expect(convocatoria.findUnique).not.toHaveBeenCalled();
    expect((create.mock.calls[0]![0] as { data: { programaId: unknown } }).data.programaId).toBe('pg-previo');
    expect((create.mock.calls[1]![0] as { data: { programaId: unknown } }).data.programaId).toBeNull();
  });

  it('los recursos globales y los archivos sin programa explícito quedan sin programa', async () => {
    const { s, tx, create, convocatoria } = servicio('pg7');
    await s.registrar({ actorId: 'u1', accion: 'usuario.roles_actualizados', recurso: 'usuario', recursoId: 'u2' }, tx);
    await s.registrar({ actorId: 'u1', accion: 'archivo.descargado', recurso: 'archivo', recursoId: 'a1' }, tx);
    await s.registrar({ actorId: 'u1', accion: 'archivo.descargado', recurso: 'archivo', recursoId: 'a1', programaId: 'pg9' }, tx);
    expect(convocatoria.findUnique).not.toHaveBeenCalled();
    expect(create.mock.calls.map((c) => (c[0] as { data: { programaId: unknown } }).data.programaId)).toEqual([null, null, 'pg9']);
  });

  it('un recurso inexistente sin programa explícito queda sin programa', async () => {
    const { s, tx, create } = servicio(null);
    await s.registrar({ actorId: 'u1', accion: 'convocatoria.editada', recurso: 'convocatoria', recursoId: 'c1' }, tx);
    expect(datosDe(create).programaId).toBeNull();
  });

  it('sanea las claves sensibles de los valores anterior y nuevo (D-336)', async () => {
    const { s, tx, create } = servicio();
    await s.registrar({ actorId: 'u1', accion: 'usuario.creado', recurso: 'usuario', valorAnterior: { correo: 'a@correo.example', contrasena: 'x' }, valorNuevo: { token: 'x', n: 1 } }, tx);
    expect(datosDe(create).valorAnterior).toEqual({ correo: 'a@correo.example', contrasena: OMITIDO });
    expect(datosDe(create).valorNuevo).toEqual({ token: OMITIDO, n: 1 });
  });
});
