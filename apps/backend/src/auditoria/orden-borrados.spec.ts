import { jest } from '@jest/globals';
import type { ConfigService } from '@nestjs/config';
import { ActividadesService } from '../actividades/actividades.service.js';
import type { ArchivosService } from '../archivos/archivos.service.js';
import { CursosService } from '../cursos/cursos.service.js';
import { EvaluacionesService } from '../evaluaciones/evaluaciones.service.js';
import { GruposService } from '../grupos/grupos.service.js';
import type { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PostulacionesService } from '../postulaciones/postulaciones.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { AuditoriaService } from './auditoria.service.js';

/**
 * D-327: un recurso que se borra en la operación ya no se puede resolver después. Cada borrado debe pedir el programa ANTES del
 * `delete` y pasarlo a `registrar`. Estas pruebas ejecutan los 7 borrados con la base simulada y comprueban el orden real de las llamadas.
 */

type Fn = ReturnType<typeof jest.fn>;

/** Cliente de transacción simulado: cualquier modelo.método existe; los conteos dan 0 y las listas, vacío. */
function crearTx() {
  const cache = new Map<string, Fn>();
  const modelo = (nombre: string) =>
    new Proxy({} as Record<string, Fn>, {
      get: (_o, metodo: string | symbol) => {
        if (typeof metodo === 'symbol') return undefined;
        const clave = `${nombre}.${metodo}`;
        if (!cache.has(clave)) {
          const base = metodo === 'count' ? async () => 0 : metodo.startsWith('findMany') ? async () => [] : async () => ({});
          cache.set(clave, jest.fn(base));
        }
        return cache.get(clave)!;
      },
    });
  const modelos = new Map<string, unknown>();
  const tx = new Proxy({} as Record<string, unknown>, {
    get: (_o, nombre: string | symbol) => {
      if (typeof nombre === 'symbol') return undefined;
      if (nombre === '$queryRaw') return jest.fn(async () => []);
      if (!modelos.has(nombre)) modelos.set(nombre, modelo(nombre));
      return modelos.get(nombre);
    },
  });
  return tx as never as Record<string, Record<string, Fn>> & { $queryRaw: Fn };
}

function entorno() {
  const tx = crearTx();
  const prisma = { $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)) } as unknown as PrismaService;
  const auditoria = { registrar: jest.fn(async () => undefined), resolverPrograma: jest.fn(async () => 'pg1') };
  return { tx, prisma, auditoria, aud: auditoria as unknown as AuditoriaService };
}

const actor = { id: 'u1', direccionIp: '::1' };

/** Comprueba que resolverPrograma se llamó antes que `borrado` y que registrar recibió el programa. */
function verificar(auditoria: ReturnType<typeof entorno>['auditoria'], borrado: Fn, recurso: string, id: string, tx: unknown) {
  const [r, i, cliente] = auditoria.resolverPrograma.mock.calls[0] as unknown as [string, string, unknown];
  expect([r, i]).toEqual([recurso, id]);
  expect(cliente === tx).toBe(true); // misma transacción que el borrado
  expect(borrado).toHaveBeenCalled();
  expect(auditoria.resolverPrograma.mock.invocationCallOrder[0]!).toBeLessThan(borrado.mock.invocationCallOrder[0]!);
  expect(auditoria.registrar).toHaveBeenCalledTimes(1);
  expect(auditoria.registrar.mock.calls[0]![0]).toMatchObject({ recurso, recursoId: id, programaId: 'pg1' });
  // Y el registro llega después del borrado.
  expect(borrado.mock.invocationCallOrder[0]!).toBeLessThan(auditoria.registrar.mock.invocationCallOrder[0]!);
}

describe('orden de los borrados: el programa se resuelve antes de borrar y se pasa a registrar (D-327)', () => {
  it('cursos: quitar módulo', async () => {
    const { tx, prisma, auditoria, aud } = entorno();
    const s = new CursosService(prisma, aud);
    jest.spyOn(s as never as { contextoDeModulo: () => Promise<unknown> }, 'contextoDeModulo').mockResolvedValue({ modulo: { id: 'm1', cursoId: 'k1' }, estado: 'borrador' });
    jest.spyOn(s, 'buscar').mockResolvedValue({} as never);
    await s.quitarModulo(actor, 'm1');
    verificar(auditoria, tx.moduloCurso!.delete!, 'modulo', 'm1', tx);
  });

  it('cursos: quitar asignatura', async () => {
    const { tx, prisma, auditoria, aud } = entorno();
    const s = new CursosService(prisma, aud);
    jest.spyOn(s as never as { contextoDeAsignatura: () => Promise<unknown> }, 'contextoDeAsignatura').mockResolvedValue({ asignatura: { id: 'a1', cursoId: 'k1' }, estado: 'borrador' });
    jest.spyOn(s, 'buscar').mockResolvedValue({} as never);
    await s.quitarAsignatura(actor, 'a1');
    verificar(auditoria, tx.asignatura!.delete!, 'asignatura', 'a1', tx);
  });

  it('grupos: borrar grupo', async () => {
    const { tx, prisma, auditoria, aud } = entorno();
    const s = new GruposService(prisma, aud, { emitir: jest.fn() } as never);
    jest.spyOn(s as never as { contextoDeGrupo: () => Promise<unknown> }, 'contextoDeGrupo').mockResolvedValue({ grupo: { id: 'g1', conjuntoId: 'cj1', nombre: 'G' } });
    tx.grupo!.count!.mockResolvedValue(2 as never);
    tx.pertenenciaGrupo!.count!.mockResolvedValue(0 as never);
    jest.spyOn(s as never as { conjunto: () => Promise<unknown> }, 'conjunto').mockResolvedValue({});
    await s.borrarGrupo(actor, 'g1');
    verificar(auditoria, tx.grupo!.delete!, 'grupo', 'g1', tx);
  });

  it('grupos: borrar conjunto', async () => {
    const { tx, prisma, auditoria, aud } = entorno();
    const s = new GruposService(prisma, aud, { emitir: jest.fn() } as never);
    jest.spyOn(s as never as { contextoDeConjunto: () => Promise<unknown> }, 'contextoDeConjunto').mockResolvedValue({ conjunto: { id: 'cj1', asignaturaId: 'a1', nombre: 'C', modo: 'x' } });
    jest.spyOn(s, 'deAsignaturaParaTutor').mockResolvedValue({} as never);
    await s.borrarConjunto(actor, 'cj1');
    verificar(auditoria, tx.conjuntoGrupos!.delete!, 'conjunto_grupos', 'cj1', tx);
  });

  it('postulaciones: descartar borrador', async () => {
    const { tx, prisma, auditoria, aud } = entorno();
    const s = new PostulacionesService(prisma, aud, {} as ArchivosService, {} as NotificacionesService, { get: () => 'America/Guayaquil' } as unknown as ConfigService);
    jest.spyOn(s, 'miPostulacion').mockResolvedValue({ id: 'p1', estado: 'borrador', documentos: [], convocatoria: { id: 'c1' } } as never);
    await s.descartar(actor, 'p1');
    verificar(auditoria, tx.postulacion!.delete!, 'postulacion', 'p1', tx);
  });

  it('actividades: borrar borrador', async () => {
    const { tx, prisma, auditoria, aud } = entorno();
    const s = new ActividadesService(prisma, aud, {} as ArchivosService, {} as NotificacionesService);
    const actividad = { id: 'ac1', asignaturaId: 'a1', titulo: 't', descripcion: null, instrucciones: null, fechaPublicacion: new Date(), fechaVencimiento: new Date(), intentosMaximos: 1, modalidad: 'individual', conjuntoId: null, estado: 'borrador' };
    jest.spyOn(s as never as { contextoDeActividad: () => Promise<unknown> }, 'contextoDeActividad').mockResolvedValue({ actividad });
    jest.spyOn(s, 'deAsignaturaParaTutor').mockResolvedValue({} as never);
    await s.borrar(actor, 'ac1');
    verificar(auditoria, tx.actividad!.delete!, 'actividad', 'ac1', tx);
  });

  it('evaluaciones: borrar borrador', async () => {
    const { tx, prisma, auditoria, aud } = entorno();
    const s = new EvaluacionesService(prisma, aud, {} as NotificacionesService);
    const evaluacion = { id: 'ev1', asignaturaId: 'a1', estado: 'borrador', titulo: 't', instrucciones: null, fechaPublicacion: new Date(), fechaApertura: new Date(), fechaCierre: new Date() };
    jest.spyOn(s as never as { contexto: () => Promise<unknown> }, 'contexto').mockResolvedValue({ evaluacion, preguntas: { preguntas: [], grupos: [] } });
    jest.spyOn(s, 'deAsignaturaParaTutor').mockResolvedValue({} as never);
    await s.borrar(actor, 'ev1');
    verificar(auditoria, tx.evaluacion!.delete!, 'evaluacion', 'ev1', tx);
  });
});
