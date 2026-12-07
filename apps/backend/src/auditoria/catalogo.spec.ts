import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ACCIONES_AUDITORIA, CATEGORIAS_AUDITORIA, RECURSOS_AUDITORIA, categoriaDeAccion, etiquetaDeAccion, etiquetaDeRecurso, type AccionAuditoria } from './catalogo.js';
import type { EntradaAuditoria } from './auditoria.service.js';

function archivosFuente(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (nombre === 'generated') return [];
    if (statSync(ruta).isDirectory()) return archivosFuente(ruta);
    return ruta.endsWith('.ts') && !/\.(spec|integracion\.spec)\.ts$/.test(ruta) ? [ruta] : [];
  });
}

describe('catálogo de la auditoría (D-331)', () => {
  it('cada acción tiene etiqueta y una categoría existente', () => {
    for (const [accion, info] of Object.entries(ACCIONES_AUDITORIA)) {
      expect(info.etiqueta.trim().length).toBeGreaterThan(3);
      expect(Object.keys(CATEGORIAS_AUDITORIA)).toContain(info.categoria);
      expect(accion).toMatch(/^[a-z_]+\.[a-z_]+$/);
    }
    for (const info of Object.values(RECURSOS_AUDITORIA)) expect(info.etiqueta.length).toBeGreaterThan(2);
  });

  it('una acción fuera del catálogo no compila', () => {
    // @ts-expect-error la acción no está en el catálogo
    const mala: EntradaAuditoria = { actorId: null, accion: 'cosa.inventada', recurso: 'usuario' };
    // @ts-expect-error el recurso no está en el catálogo
    const mala2: EntradaAuditoria = { actorId: null, accion: 'usuario.creado', recurso: 'cosa_inventada' };
    expect([mala, mala2]).toHaveLength(2);
  });

  it('toda acción escrita literalmente en el código está catalogada', () => {
    const usadas = new Set<string>();
    for (const archivo of archivosFuente(join(process.cwd(), 'src'))) {
      const texto = readFileSync(archivo, 'utf8');
      // `accion: <expresión>` (incluye ternarias) y las llamadas que reciben la acción como argumento.
      const expresiones = [...texto.matchAll(/accion:\s*([^,\n}]+)/g)].map((m) => m[1]!);
      const llamadas = [...texto.matchAll(/(?:cambiarEstado|transicionPostulacion)\([^\n]*\)/g)].map((m) => m[0]);
      for (const e of [...expresiones, ...llamadas]) for (const m of e.matchAll(/'([a-z_]+\.[a-z_]+)'/g)) usadas.add(m[1]!);
    }
    expect(usadas.size).toBeGreaterThan(100);
    const sinCatalogar = [...usadas].filter((a) => !(a in ACCIONES_AUDITORIA));
    expect(sinCatalogar).toEqual([]);
  });

  it('las operaciones que borran el recurso antes de auditar pasan el programa explícito (D-327)', () => {
    const borrados = ['actividad.borrada', 'evaluacion.borrada', 'grupo.borrado', 'conjunto_grupos.borrado', 'modulo.quitado', 'asignatura.quitada', 'postulacion.borrador_descartado'];
    const codigo = archivosFuente(join(process.cwd(), 'src')).map((a) => readFileSync(a, 'utf8')).join('\n');
    for (const accion of borrados) {
      const i = codigo.indexOf(`accion: '${accion}'`);
      expect(i).toBeGreaterThan(-1);
      // Dentro de la misma llamada a registrar (hasta el cierre del objeto de la entrada).
      const llamada = codigo.slice(i, codigo.indexOf('tx,', i));
      expect(llamada).toContain('programaId');
    }
  });

  it('las acciones de las plantillas dinámicas están expandidas', () => {
    const esperadas: AccionAuditoria[] = [
      'convocatoria.programar', 'convocatoria.iniciar', 'convocatoria.cerrar', 'convocatoria.suspender', 'convocatoria.reanudar', 'convocatoria.cancelar',
      'admision.admitida', 'admision.no_admitida', 'admision.lista_espera',
      'asignacion.suspendida', 'asignacion.reactivada', 'asignacion.finalizada',
      'asignacion_tutor.suspendida', 'asignacion_tutor.reactivada', 'asignacion_tutor.finalizada',
      'calificacion.calificada', 'calificacion.archivo_retirado', 'evaluacion_calificacion.no_rendida', 'evaluacion_calificacion.nota_recalculada',
      'admision.cupo_asignado',
    ];
    for (const a of esperadas) expect(Object.keys(ACCIONES_AUDITORIA)).toContain(a);
  });

  it('las etiquetas y categorías se consultan por nombre; lo desconocido no se pierde', () => {
    expect(etiquetaDeAccion('usuario.roles_actualizados')).toBe('Roles actualizados');
    expect(categoriaDeAccion('usuario.roles_actualizados')).toBe('roles');
    expect(etiquetaDeAccion('antigua.cosa')).toBe('antigua.cosa');
    expect(categoriaDeAccion('antigua.cosa')).toBe('otras');
    expect(etiquetaDeRecurso('matricula')).toBe('Matrícula');
    expect(etiquetaDeRecurso('desconocido')).toBe('desconocido');
  });
});
