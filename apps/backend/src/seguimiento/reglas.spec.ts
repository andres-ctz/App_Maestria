import { Prisma } from '../generated/prisma/client.js';
import { cursoPermiteEscribir, esFutura, estaBajoMinimo, estaVencido, estadoDeActividadParaMatricula, estadoDeEvaluacionParaMatricula, fechaTexto, hoyEnZona, notaDeActividadParaMatricula, validarCambioEstado, validarDatosDeTipo } from './reglas.js';

describe('Reglas del seguimiento (D-279, D-281, D-284)', () => {
  const limite = new Date('2026-12-05T00:00:00Z'); // columna date: 05/12/2026

  describe('estaVencido: fin del día en America/Guayaquil (UTC-5)', () => {
    it('no vence durante el día de la fecha límite, hasta 23:59:59 hora de Ecuador', () => {
      expect(estaVencido('pendiente', limite, new Date('2026-12-05T04:59:59Z'))).toBe(false); // 04/12 23:59 local: aún no es el día
      expect(estaVencido('pendiente', limite, new Date('2026-12-06T04:59:59.999Z'))).toBe(false); // 05/12 23:59:59.999 local
    });

    it('vence a las 00:00 del día siguiente en Ecuador (05:00 UTC)', () => {
      expect(estaVencido('pendiente', limite, new Date('2026-12-06T05:00:00Z'))).toBe(true);
      expect(estaVencido('pendiente', limite, new Date('2026-12-07T12:00:00Z'))).toBe(true);
    });

    it('solo los pendientes vencen', () => {
      for (const estado of ['cumplido', 'no_cumplido', 'cancelado'] as const) {
        expect(estaVencido(estado, limite, new Date('2027-01-01T00:00:00Z'))).toBe(false);
      }
    });
  });

  describe('validarCambioEstado', () => {
    it('desde pendiente se puede cumplir sin motivo', () => {
      expect(validarCambioEstado('pendiente', 'cumplido', null)).toBeNull();
    });
    it('no cumplido y cancelado exigen motivo de al menos 3 caracteres', () => {
      expect(validarCambioEstado('pendiente', 'no_cumplido', null)).toBe('motivo-obligatorio');
      expect(validarCambioEstado('pendiente', 'cancelado', 'ab')).toBe('motivo-obligatorio');
      expect(validarCambioEstado('pendiente', 'cancelado', 'Ya no aplica')).toBeNull();
    });
    it('solo se sale de pendiente, una vez', () => {
      expect(validarCambioEstado('cumplido', 'cancelado', 'Motivo')).toBe('transicion-invalida');
      expect(validarCambioEstado('no_cumplido', 'cumplido', null)).toBe('transicion-invalida');
      expect(validarCambioEstado('pendiente', 'pendiente', null)).toBe('transicion-invalida');
    });
  });

  describe('validarDatosDeTipo', () => {
    it('el contacto de tutoría exige medio y resultado', () => {
      expect(validarDatosDeTipo('contacto_tutoria', 'llamada', 'contactado')).toBeNull();
      expect(validarDatosDeTipo('contacto_tutoria', undefined, 'contactado')).not.toBeNull();
      expect(validarDatosDeTipo('contacto_tutoria', 'llamada', undefined)).not.toBeNull();
    });
    it('seguimiento y observación no llevan medio ni resultado', () => {
      expect(validarDatosDeTipo('seguimiento', undefined, undefined)).toBeNull();
      expect(validarDatosDeTipo('observacion', 'correo', undefined)).not.toBeNull();
    });
  });

  describe('fechas', () => {
    it('esFutura admite un minuto de margen', () => {
      const ahora = new Date('2026-12-05T15:00:00Z');
      expect(esFutura(new Date('2026-12-05T15:00:30Z'), ahora)).toBe(false);
      expect(esFutura(new Date('2026-12-05T15:05:00Z'), ahora)).toBe(true);
    });
    it('hoyEnZona usa la fecha de Ecuador', () => {
      expect(hoyEnZona(new Date('2026-12-06T03:00:00Z'))).toBe('2026-12-05');
      expect(hoyEnZona(new Date('2026-12-06T05:00:00Z'))).toBe('2026-12-06');
    });
    it('fechaTexto da DD/MM/AAAA', () => {
      expect(fechaTexto('2026-12-05')).toBe('05/12/2026');
    });
  });

  it('el curso permite escribir solo En curso o Finalizado (D-284)', () => {
    expect(cursoPermiteEscribir('en_curso')).toBe(true);
    expect(cursoPermiteEscribir('finalizado')).toBe(true);
    expect(cursoPermiteEscribir('suspendido')).toBe(false);
    expect(cursoPermiteEscribir('en_preparacion')).toBe(false);
  });
});

describe('Indicadores del seguimiento (§13.2; D-285, D-286)', () => {
  const t = (iso: string) => new Date(iso);
  const act = { estado: 'publicada' as const, fechaPublicacion: t('2026-11-01T00:00:00Z'), vencimientoVigente: t('2026-12-01T12:00:00Z') };

  describe('actividad vencida en la frontera del plazo efectivo', () => {
    it('antes del plazo es pendiente y justo en el plazo ya está vencida (sin entrega)', () => {
      expect(estadoDeActividadParaMatricula(act, [], 0, t('2026-12-01T11:59:59.999Z'))).toMatchObject({ visible: true, estado: 'pendiente' });
      expect(estadoDeActividadParaMatricula(act, [], 0, t('2026-12-01T12:00:00Z'))).toMatchObject({ visible: true, estado: 'vencida' });
    });

    it('una concesión mayor mueve la frontera; una menor no acorta el plazo', () => {
      const concesion = t('2026-12-03T12:00:00Z');
      expect(estadoDeActividadParaMatricula(act, [concesion], 0, t('2026-12-02T00:00:00Z')).estado).toBe('pendiente');
      expect(estadoDeActividadParaMatricula(act, [concesion], 0, t('2026-12-03T12:00:00Z')).estado).toBe('vencida');
      expect(estadoDeActividadParaMatricula(act, [t('2026-11-20T00:00:00Z')], 0, t('2026-12-01T12:00:00Z')).estado).toBe('vencida');
    });

    it('con intento propio o de su grupo (los intentos que llegan) queda entregada aunque haya vencido', () => {
      expect(estadoDeActividadParaMatricula(act, [], 1, t('2026-12-05T00:00:00Z')).estado).toBe('entregada');
    });

    it('borrador y programada no son visibles', () => {
      expect(estadoDeActividadParaMatricula({ ...act, estado: 'borrador' }, [], 0, t('2026-12-05T00:00:00Z')).visible).toBe(false);
      expect(estadoDeActividadParaMatricula(act, [], 0, t('2026-10-31T00:00:00Z')).visible).toBe(false);
    });
  });

  describe('evaluación sin rendir', () => {
    const ev = { estado: 'publicada' as const, fechaApertura: t('2026-11-10T00:00:00Z'), cierreVigente: t('2026-12-01T12:00:00Z') };
    it('cerrada sin intentos ni calificación es sin rendir; con su cierre efectivo aún abierto, pendiente', () => {
      expect(estadoDeEvaluacionParaMatricula(ev, [], 0, null, t('2026-12-02T00:00:00Z')).estado).toBe('sin_rendir');
      expect(estadoDeEvaluacionParaMatricula(ev, [t('2026-12-04T00:00:00Z')], 0, null, t('2026-12-02T00:00:00Z'))).toMatchObject({ estado: 'pendiente', disponibilidad: 'abierta' });
    });
    it('con intentos queda rendida y «No rendida» manda aunque haya intentos', () => {
      expect(estadoDeEvaluacionParaMatricula(ev, [], 1, null, t('2026-12-02T00:00:00Z')).estado).toBe('rendida');
      expect(estadoDeEvaluacionParaMatricula(ev, [], 0, { noRendida: false }, t('2026-12-02T00:00:00Z')).estado).toBe('rendida');
      expect(estadoDeEvaluacionParaMatricula(ev, [], 0, { noRendida: true }, t('2026-12-02T00:00:00Z')).estado).toBe('sin_rendir');
    });
    it('programada (sin abrir) no es visible', () => {
      expect(estadoDeEvaluacionParaMatricula(ev, [], 0, null, t('2026-11-05T00:00:00Z')).visible).toBe(false);
    });
  });

  describe('nota bajo el mínimo (P3: estrictamente menor)', () => {
    it('69,99 está bajo 70; 70 y 70,00 no', () => {
      expect(estaBajoMinimo(new Prisma.Decimal('69.99'), 70)).toBe(true);
      expect(estaBajoMinimo(new Prisma.Decimal('70'), 70)).toBe(false);
      expect(estaBajoMinimo(new Prisma.Decimal('70.01'), 70)).toBe(false);
    });
    it('la nota de una actividad es la que cuenta, con su ajuste individual', () => {
      const f = (id: string, nota: string, enviadoEn: string, ajuste: string | null = null) => ({ calificacionId: id, sinEntrega: false, enviadoEn: t(enviadoEn), nota, notaAjustada: ajuste });
      // La del grupo anterior (D-160) cuenta, y su ajuste individual manda sobre la nota.
      const n = notaDeActividadParaMatricula([f('b', '90', '2026-11-20T00:00:00Z'), f('a', '60', '2026-11-10T00:00:00Z', '69.99')]);
      expect(n?.toFixed(2)).toBe('69.99');
      expect(notaDeActividadParaMatricula([])).toBeNull();
    });
  });
});
