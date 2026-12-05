import { cursoPermiteEscribir, esFutura, estaVencido, fechaTexto, hoyEnZona, validarCambioEstado, validarDatosDeTipo } from './reglas.js';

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
