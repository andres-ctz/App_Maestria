import type { ConfigService } from '@nestjs/config';
import { AlmacenamientoMemoria } from './almacenamiento.js';
import { ArchivosService } from './archivos.service.js';

const jest = import.meta.jest;

function servicio() {
  const auditoria = { registrar: jest.fn(async () => undefined) };
  const almacenamiento = new AlmacenamientoMemoria();
  const s = new ArchivosService({ get: () => undefined } as unknown as ConfigService, auditoria as never, almacenamiento);
  return { s, auditoria, almacenamiento };
}

describe('ArchivosService.abrir', () => {
  it('un archivo en cuarentena es un 404 y no audita', async () => {
    const { s, auditoria } = servicio();
    await expect(s.abrir({ id: 'a1', claveAlmacenamiento: 'k', estado: 'en_cuarentena' }, { actorId: 'u1', auditar: true, contexto: {} })).rejects.toMatchObject({ status: 404 });
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('un archivo eliminado por retención es un 404 aunque su clave exista, y no audita (D-404)', async () => {
    const { s, auditoria, almacenamiento } = servicio();
    await almacenamiento.guardar('k', Buffer.from('contenido'));
    await expect(s.abrir({ id: 'a1', claveAlmacenamiento: 'k', estado: 'eliminado' }, { actorId: 'u1', auditar: true, contexto: {} })).rejects.toMatchObject({ status: 404 });
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('eliminarContenido borra el contenido del almacenamiento', async () => {
    const { s, almacenamiento } = servicio();
    await almacenamiento.guardar('k', Buffer.from('contenido'));
    await s.eliminarContenido('k');
    expect(await s.existeContenido('k')).toBe(false);
  });

  it('con auditar registra archivo.descargado y devuelve el flujo', async () => {
    const { s, auditoria, almacenamiento } = servicio();
    await almacenamiento.guardar('k', Buffer.from('contenido'));
    const flujo = await s.abrir({ id: 'a1', claveAlmacenamiento: 'k', estado: 'activo' }, { actorId: 'u1', auditar: true, contexto: { postulacionId: 'p1' } });
    flujo.destroy();
    expect(auditoria.registrar).toHaveBeenCalledWith({ actorId: 'u1', accion: 'archivo.descargado', recurso: 'archivo', recursoId: 'a1', valorNuevo: { postulacionId: 'p1' } });
  });

  it('pasa el programa a la auditoría de la descarga (D-327)', async () => {
    const { s, auditoria, almacenamiento } = servicio();
    await almacenamiento.guardar('k', Buffer.from('contenido'));
    const flujo = await s.abrir({ id: 'a1', claveAlmacenamiento: 'k', estado: 'activo' }, { actorId: 'u1', auditar: true, contexto: {}, programaId: 'pg1' });
    flujo.destroy();
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'archivo.descargado', programaId: 'pg1' }));
  });

  it('si el contenido no existe es un 404 y no audita; pasa la dirección IP al auditar', async () => {
    const { s, auditoria, almacenamiento } = servicio();
    await expect(s.abrir({ id: 'a1', claveAlmacenamiento: 'falta', estado: 'activo' }, { actorId: 'u1', auditar: true, contexto: {} })).rejects.toMatchObject({ status: 404 });
    expect(auditoria.registrar).not.toHaveBeenCalled();
    await almacenamiento.guardar('k', Buffer.from('x'));
    (await s.abrir({ id: 'a1', claveAlmacenamiento: 'k', estado: 'activo' }, { actorId: 'u1', auditar: true, contexto: {}, direccionIp: '10.0.0.1' })).destroy();
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ direccionIp: '10.0.0.1' }));
  });

  it('sin auditar no registra nada', async () => {
    const { s, auditoria, almacenamiento } = servicio();
    await almacenamiento.guardar('k', Buffer.from('x'));
    (await s.abrir({ id: 'a1', claveAlmacenamiento: 'k', estado: 'archivado' }, { actorId: 'u1', auditar: false, contexto: {} })).destroy();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('regla única D-313: audita a quien no subió el archivo, salvo la persona dueña', () => {
    expect(ArchivosService.auditarDescarga('autor', 'otro', false)).toBe(true);
    expect(ArchivosService.auditarDescarga('autor', 'autor', false)).toBe(false);
    expect(ArchivosService.auditarDescarga('autor', 'dueno', true)).toBe(false);
  });
});
