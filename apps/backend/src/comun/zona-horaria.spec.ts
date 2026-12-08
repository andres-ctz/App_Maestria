import Joi from 'joi';
import { ESQUEMA_ETIQUETA_ZONA, ESQUEMA_ZONA_HORARIA, etiquetaZona, fechaHoraVista, finDelDiaEnZona, instanteEnZona, localEnZona, textoEnZona, zonaInstitucional } from './zona-horaria.js';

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

describe('zona configurable (TIME_ZONE, ETIQUETA_ZONA_HORARIA)', () => {
  const original = { zona: process.env.TIME_ZONE, etiqueta: process.env.ETIQUETA_ZONA_HORARIA };
  afterEach(() => {
    if (original.zona === undefined) delete process.env.TIME_ZONE;
    else process.env.TIME_ZONE = original.zona;
    if (original.etiqueta === undefined) delete process.env.ETIQUETA_ZONA_HORARIA;
    else process.env.ETIQUETA_ZONA_HORARIA = original.etiqueta;
  });

  it('sin variables: America/Guayaquil y «hora de Ecuador»', () => {
    delete process.env.TIME_ZONE;
    delete process.env.ETIQUETA_ZONA_HORARIA;
    expect(zonaInstitucional()).toBe('America/Guayaquil');
    expect(etiquetaZona()).toBe('hora de Ecuador');
    expect(textoEnZona(new Date('2026-12-06T04:30:00Z'))).toBe('05/12/2026 23:30');
  });

  it('lee la variable en cada llamada y los valores por defecto la siguen (America/Bogota)', () => {
    process.env.TIME_ZONE = 'America/Bogota';
    expect(zonaInstitucional()).toBe('America/Bogota');
    expect(instanteEnZona('2026-12-02T08:30')?.toISOString()).toBe('2026-12-02T13:30:00.000Z');
    expect(fechaHoraVista(new Date('2026-12-06T04:30:00Z')).texto).toBe('05/12/2026 23:30');
  });

  it('Europe/Madrid respeta el horario de verano', () => {
    process.env.TIME_ZONE = 'Europe/Madrid';
    expect(instanteEnZona('2026-12-02T08:30')?.toISOString()).toBe('2026-12-02T07:30:00.000Z'); // UTC+1
    expect(instanteEnZona('2026-07-02T08:30')?.toISOString()).toBe('2026-07-02T06:30:00.000Z'); // UTC+2
    expect(finDelDiaEnZona(new Date('2026-12-15T00:00:00Z')).toISOString()).toBe('2026-12-15T23:00:00.000Z');
    expect(localEnZona(new Date('2026-07-02T06:30:00Z'))).toBe('2026-07-02T08:30');
  });

  it('la etiqueta se define con ETIQUETA_ZONA_HORARIA', () => {
    process.env.ETIQUETA_ZONA_HORARIA = 'hora de Colombia';
    expect(etiquetaZona()).toBe('hora de Colombia');
  });

  it('Joi acepta zonas válidas, aplica el valor por defecto y rechaza las inválidas', () => {
    const esquema = Joi.object({ TIME_ZONE: ESQUEMA_ZONA_HORARIA, ETIQUETA_ZONA_HORARIA: ESQUEMA_ETIQUETA_ZONA });
    expect(esquema.validate({}).value).toEqual({ TIME_ZONE: 'America/Guayaquil' });
    expect(esquema.validate({ TIME_ZONE: 'Europe/Madrid', ETIQUETA_ZONA_HORARIA: 'hora de España' }).error).toBeUndefined();
    const malo = esquema.validate({ TIME_ZONE: 'Marte/Olympus' });
    expect(malo.error?.message).toContain('TIME_ZONE debe ser una zona horaria válida');
  });
});
