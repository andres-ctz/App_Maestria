import { BadRequestException } from '@nestjs/common';
import { FiltroReporteDto } from './dto.js';
import { normalizarFiltros, rangoFecha, rangoInstante } from './filtros.js';

const dto = (datos: Partial<FiltroReporteDto>) => Object.assign(new FiltroReporteDto(), datos);
const codigo = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    return ((e as BadRequestException).getResponse() as { error: string }).error;
  }
  throw new Error('No lanzó');
};

describe('filtros de los reportes', () => {
  it('rechaza un filtro que el reporte no declara', () => {
    expect(codigo(() => normalizarFiltros('programas', dto({ convocatoriaId: 'c1' })))).toBe('filtro-no-admitido');
    expect(codigo(() => normalizarFiltros('listas-espera', dto({ estado: 'recibida' })))).toBe('filtro-no-admitido');
  });

  it('valida los estados contra la lista del reporte (los borradores no existen en los reportes)', () => {
    expect(normalizarFiltros('postulaciones', dto({ estado: 'recibida' })).aplicados).toEqual({ estado: 'recibida' });
    expect(codigo(() => normalizarFiltros('postulaciones', dto({ estado: 'borrador' })))).toBe('filtro-invalido');
    expect(codigo(() => normalizarFiltros('matriculas', dto({ estado: 'lista_espera' })))).toBe('filtro-invalido');
    expect(codigo(() => normalizarFiltros('admisiones', dto({ resultado: 'validada' })))).toBe('filtro-invalido');
    expect(normalizarFiltros('admisiones', dto({ resultado: 'lista_espera' })).filtros.resultado).toBe('lista_espera');
  });

  it('interpreta las fechas en America/Guayaquil: el 05/12 a las 23:30 entra en hasta=2026-12-05', () => {
    const { filtros } = normalizarFiltros('postulaciones', dto({ desde: '2026-12-05', hasta: '2026-12-05' }));
    const r = rangoInstante(filtros)!;
    expect(r.gte!.toISOString()).toBe('2026-12-05T05:00:00.000Z');
    expect(r.lt!.toISOString()).toBe('2026-12-06T05:00:00.000Z');
    const a2305 = new Date('2026-12-06T04:30:00.000Z'); // 05/12 23:30 en Guayaquil
    const a0000 = new Date('2026-12-06T05:00:00.000Z'); // 06/12 00:00
    expect(a2305 >= r.gte! && a2305 < r.lt!).toBe(true);
    expect(a0000 < r.lt!).toBe(false);
  });

  it('las fechas de calendario (@db.Date) van sin desfase y con ambos extremos incluidos', () => {
    const { filtros } = normalizarFiltros('convocatorias', dto({ desde: '2026-11-01', hasta: '2026-11-30' }));
    expect(rangoFecha(filtros)).toEqual({ gte: new Date('2026-11-01T00:00:00Z'), lte: new Date('2026-11-30T00:00:00Z') });
    expect(rangoFecha(normalizarFiltros('convocatorias', dto({})).filtros)).toBeUndefined();
    expect(rangoInstante(normalizarFiltros('postulaciones', dto({})).filtros)).toBeUndefined();
  });

  it('desde posterior a hasta y fechas inexistentes son 400', () => {
    expect(codigo(() => normalizarFiltros('matriculas', dto({ desde: '2026-12-06', hasta: '2026-12-05' })))).toBe('rango-invalido');
    expect(codigo(() => normalizarFiltros('matriculas', dto({ desde: '2026-02-31' })))).toBe('fecha-invalida');
    expect(codigo(() => normalizarFiltros('matriculas', dto({ hasta: '2026-13-01' })))).toBe('fecha-invalida');
  });
});
