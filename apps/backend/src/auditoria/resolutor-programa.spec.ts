import { RECURSOS_AUDITORIA, type RecursoConPrograma } from './catalogo.js';
import { RESOLUTORES_PROGRAMA, type ClienteLectura } from './resolutor-programa.js';

/**
 * Cliente falso: `findUnique` devuelve un objeto con la forma de su `select`, con el programa esperado en
 * cada `programaId` (y `id` en `programa`). Así se comprueba que cada resolutor recorre hasta el programa y no
 * se queda corto. Que las relaciones existan lo garantiza el tipado de Prisma (tsc).
 */
function respuestaDe(select: Record<string, unknown>, programa: string): Record<string, unknown> {
  const salida: Record<string, unknown> = {};
  for (const [clave, valor] of Object.entries(select)) {
    if (valor && typeof valor === 'object' && 'select' in valor) salida[clave] = respuestaDe((valor as { select: Record<string, unknown> }).select, programa);
    else salida[clave] = clave === 'programaId' || clave === 'id' ? programa : 'x';
  }
  return salida;
}

function cliente(programa: string | null) {
  const consultas: string[] = [];
  const delegado = (nombre: string) => ({
    findUnique: async ({ select }: { select: Record<string, unknown> }) => {
      consultas.push(nombre);
      return programa === null ? null : respuestaDe(select, programa);
    },
  });
  const c = new Proxy({}, { get: (_t, nombre: string) => delegado(nombre) }) as unknown as ClienteLectura;
  return { c, consultas };
}

const conPrograma = Object.entries(RECURSOS_AUDITORIA).filter(([, i]) => i.ambito === 'programa').map(([r]) => r as RecursoConPrograma);

describe('resolución del programa de un evento (D-327)', () => {
  it('hay un resolutor por cada recurso con ámbito de programa y ninguno de más', () => {
    expect(Object.keys(RESOLUTORES_PROGRAMA).sort()).toEqual([...conPrograma].sort());
    expect(conPrograma.length).toBeGreaterThanOrEqual(25);
  });

  it.each(conPrograma)('%s devuelve el programa correcto', async (recurso) => {
    const { c } = cliente('pg-esperado');
    expect(await RESOLUTORES_PROGRAMA[recurso](c, 'id1')).toBe('pg-esperado');
  });

  it.each(conPrograma)('%s: si el recurso ya no existe devuelve null', async (recurso) => {
    const { c } = cliente(null);
    expect(await RESOLUTORES_PROGRAMA[recurso](c, 'id1')).toBeNull();
  });

  it('una solicitud de plazo se resuelve por la actividad o por la evaluación', async () => {
    const c = { solicitudPlazo: { findUnique: async () => ({ actividad: null, evaluacion: { asignatura: { curso: { convocatoria: { programaId: 'pg-ev' } } } } }) } } as unknown as ClienteLectura;
    expect(await RESOLUTORES_PROGRAMA.solicitud_plazo(c, 's1')).toBe('pg-ev');
  });
});
