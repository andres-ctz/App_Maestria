import { finDelDiaEnZona, instanteEnZona, localEnZona, textoEnZona } from './zona-horaria.js';

describe('zona horaria de Ecuador (America/Guayaquil, UTC-5 sin horario de verano)', () => {
  it('interpreta la hora local sin desfase', () => {
    expect(instanteEnZona('2026-12-02T08:30')?.toISOString()).toBe('2026-12-02T13:30:00.000Z');
    expect(instanteEnZona('2026-12-31T23:59')?.toISOString()).toBe('2027-01-01T04:59:00.000Z');
    expect(instanteEnZona('2026-01-01T00:00')?.toISOString()).toBe('2026-01-01T05:00:00.000Z');
  });

  it('rechaza formatos con desfase, segundos, fechas inexistentes y horas fuera de rango', () => {
    for (const malo of ['2026-12-02T08:30Z', '2026-12-02T08:30:00', '2026-12-02T08:30-05:00', '2026-02-30T10:00', '2026-13-01T10:00', '2026-12-02T24:00', '2026-12-02T10:60', '2026-12-02 10:00', '', '02/12/2026 10:00']) {
      expect(instanteEnZona(malo)).toBeNull();
    }
    expect(instanteEnZona('2028-02-29T10:00')).not.toBeNull();
    expect(instanteEnZona('2026-02-29T10:00')).toBeNull();
  });

  it('el texto DD/MM/AAAA HH:mm y el valor local ida y vuelta coinciden, también en el cambio de día', () => {
    const i = instanteEnZona('2026-12-31T23:59')!;
    expect(textoEnZona(i)).toBe('31/12/2026 23:59');
    expect(localEnZona(i)).toBe('2026-12-31T23:59');
    expect(textoEnZona(new Date('2027-01-01T04:59:00Z'))).toBe('31/12/2026 23:59');
    expect(textoEnZona(new Date('2027-01-01T05:00:00Z'))).toBe('01/01/2027 00:00');
  });

  it('el fin del día de una fecha @db.Date es la medianoche local siguiente: a las 20:00 del último día aún no se pasa', () => {
    const fechaFin = new Date('2027-01-29T00:00:00Z');
    const fin = finDelDiaEnZona(fechaFin);
    expect(fin.toISOString()).toBe('2027-01-30T05:00:00.000Z');
    expect(instanteEnZona('2027-01-29T20:00')!.getTime()).toBeLessThan(fin.getTime());
    expect(instanteEnZona('2027-01-30T00:00')!.getTime()).toBe(fin.getTime());
  });
});
