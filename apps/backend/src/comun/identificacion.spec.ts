import { MENSAJE_CEDULA_INVALIDA, MENSAJE_PASAPORTE_INVALIDO, mensajeIdentificacionInvalida, normalizarIdentificacion } from './identificacion.js';

describe('identificación', () => {
  it('normaliza y valida cédula y pasaporte', () => {
    expect(normalizarIdentificacion('cedula', '99 1234-5678')).toBe('9912345678');
    expect(normalizarIdentificacion('cedula', '12345')).toBeNull();
    expect(normalizarIdentificacion('pasaporte', 'ab12345')).toBe('AB12345');
    expect(normalizarIdentificacion('pasaporte', 'a#1')).toBeNull();
  });

  it('los mensajes salen de las constantes', () => {
    expect(mensajeIdentificacionInvalida('cedula')).toBe(MENSAJE_CEDULA_INVALIDA);
    expect(mensajeIdentificacionInvalida('pasaporte')).toBe(MENSAJE_PASAPORTE_INVALIDO);
    expect(MENSAJE_CEDULA_INVALIDA).toBe('La cédula debe tener 10 dígitos.');
    expect(MENSAJE_PASAPORTE_INVALIDO).toBe('El pasaporte debe tener entre 5 y 20 letras o números.');
  });
});
