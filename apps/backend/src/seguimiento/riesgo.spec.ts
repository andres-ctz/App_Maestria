import { CRITERIOS_RIESGO_VIGENTES, RIESGO_PENDIENTE, type CriteriosRiesgo } from './riesgo.js';
import type { IndicadoresMatricula } from './indicadores.service.js';

/** Criterios FICTICIOS, solo para probar el contrato: no son los criterios de la institución (pendientes, §23). */
const CRITERIOS_FICTICIOS: CriteriosRiesgo = {
  version: 'ficticio-prueba-1',
  evaluar: (i) => {
    if (i.compromisosVencidos.cantidad < 0) return null;
    const n = i.actividadesVencidas.cantidad;
    return { nivel: n >= 2 ? 'alto' : n === 1 ? 'medio' : 'bajo', explicacion: `Prueba: ${n} actividad(es) vencida(s).` };
  },
};

const con = (vencidas: number) => ({ actividadesVencidas: { cantidad: vencidas, items: [] }, compromisosVencidos: { cantidad: 0, items: [] } }) as unknown as IndicadoresMatricula;

describe('Criterios de riesgo (contrato)', () => {
  it('en producción no hay criterios configurados', () => {
    expect(CRITERIOS_RIESGO_VIGENTES).toBeNull();
    expect(RIESGO_PENDIENTE).toEqual({ estado: 'pendiente-definicion-institucional', nivel: null });
  });

  it('unos criterios ficticios son una función pura de los indicadores, con versión y explicación', () => {
    expect(CRITERIOS_FICTICIOS.evaluar(con(0))).toEqual({ nivel: 'bajo', explicacion: 'Prueba: 0 actividad(es) vencida(s).' });
    expect(CRITERIOS_FICTICIOS.evaluar(con(1))?.nivel).toBe('medio');
    expect(CRITERIOS_FICTICIOS.evaluar(con(2))?.nivel).toBe('alto');
    expect(CRITERIOS_FICTICIOS.evaluar(con(2))).toEqual(CRITERIOS_FICTICIOS.evaluar(con(2)));
    expect(CRITERIOS_FICTICIOS.version).toBe('ficticio-prueba-1');
  });
});
