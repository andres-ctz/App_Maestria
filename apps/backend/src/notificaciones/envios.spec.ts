import { correoNotificacion } from '../correo/plantillas.js';
import { errorSinDestinatario } from '../correo/correo.service.js';
import { MAX_INTENTOS_ENVIO, enlaceAbsoluto, esperaDespuesDelIntento } from './envios.service.js';

describe('Reintentos de correo (D-298)', () => {
  it('espera 1, 5, 15 y 60 minutos tras cada fallo y luego no hay más intentos', () => {
    const minutos = [1, 2, 3, 4, 5].map((n) => esperaDespuesDelIntento(n));
    expect(minutos).toEqual([60_000, 300_000, 900_000, 3_600_000, null]);
    expect(MAX_INTENTOS_ENVIO).toBe(5);
    expect(esperaDespuesDelIntento(9)).toBeNull();
  });
});

describe('Enlace absoluto del correo', () => {
  it('compone URL_FRONTEND con una ruta interna', () => {
    expect(enlaceAbsoluto('http://localhost:3000', '/postulante/postulaciones')).toBe('http://localhost:3000/postulante/postulaciones');
    expect(enlaceAbsoluto('https://app.example/', '/notificaciones')).toBe('https://app.example/notificaciones');
  });

  it.each(['//evil.example', 'https://evil.example', 'javascript:alert(1)', '/\\evil.example', 'sin-barra', ''])('no enlaza %j', (enlace) => {
    expect(enlaceAbsoluto('http://localhost:3000', enlace)).toBeNull();
  });

  it('sin enlace no hay enlace', () => {
    expect(enlaceAbsoluto('http://localhost:3000', null)).toBeNull();
  });
});

describe('Plantilla del correo de notificación (D-297)', () => {
  it('es genérica: título, texto fijo y enlace; sin nombre ni datos personales', () => {
    const c = correoNotificacion('ana.paz@correo.example', 'Resultado de admisión', 'http://localhost:3000/postulante/postulaciones');
    expect(c.asunto).toBe('Resultado de admisión');
    for (const cuerpo of [c.texto, c.html]) {
      expect(cuerpo).toContain('Tienes una novedad en App Maestría');
      expect(cuerpo).toContain('http://localhost:3000/postulante/postulaciones');
      expect(cuerpo).not.toContain('ana.paz');
      expect(cuerpo).not.toMatch(/Hola,|nota|motivo|observaci/i);
    }
  });

  it('sin enlace pide ingresar a la aplicación', () => {
    const c = correoNotificacion('a@correo.example', 'Aviso', null);
    expect(c.texto).toContain('Ingresa a la aplicación');
    expect(c.html).not.toContain('href=');
  });
});

describe('Error de envío sin destinatario', () => {
  it('quita el destinatario y cualquier correo, y trunca', () => {
    const e = errorSinDestinatario(new Error('550 rechazado para ana.paz@correo.example <otra@x.example>'), 'ana.paz@correo.example');
    expect(e).not.toContain('@');
    expect(errorSinDestinatario(new Error('x'.repeat(1000)))).toHaveLength(300);
  });
});
