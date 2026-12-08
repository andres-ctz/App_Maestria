import { CATALOGO, CATEGORIAS, ENLACES, debeNotificar, enlaceSeguro, esEnlaceInterno } from './catalogo.js';

describe('Catálogo de notificaciones (§14.2)', () => {
  it('cubre las 14 categorías de §14.2', () => {
    expect(CATEGORIAS).toHaveLength(14);
    const usadas = new Set(Object.values(CATALOGO).map((t) => t.categoria));
    for (const categoria of CATEGORIAS) expect(usadas.has(categoria)).toBe(true);
  });

  it('el recordatorio de plazo está declarado e inactivo; los demás tipos están activos', () => {
    expect(CATALOGO.recordatorio_plazo.activo).toBe(false);
    expect(Object.entries(CATALOGO).filter(([, t]) => !t.activo).map(([k]) => k)).toEqual(['recordatorio_plazo']);
  });

  it('todo tipo tiene al menos el canal interno y una plantilla genérica sin datos sensibles', () => {
    for (const t of Object.values(CATALOGO)) {
      expect(t.canales).toContain('interna');
      expect(t.titulo.length).toBeGreaterThan(0);
      expect(t.cuerpo).not.toMatch(/\d{10}|@|motivo:/i);
    }
  });

  it('los enlaces del catálogo son rutas internas válidas', () => {
    for (const t of Object.values(CATALOGO)) {
      const enlace = t.enlace({ evaluacionId: 'abc123' });
      if (enlace !== null) expect(esEnlaceInterno(enlace)).toBe(true);
    }
    expect(ENLACES.evaluacionEstudiante('a/b c')).toBe('/estudiante/evaluaciones/a%2Fb%20c');
  });

  it.each(['//evil.example', 'https://evil.example', 'javascript:alert(1)', '/\\evil.example', 'estudiante/evaluaciones', '', '/a b', '/../x', '/a\nb', '/https://x'])('rechaza el enlace %j', (enlace) => {
    expect(esEnlaceInterno(enlace)).toBe(false);
    expect(() => enlaceSeguro(enlace)).toThrow();
  });

  it('los avisos de riesgo alto (D-417) están activos, sin datos sensibles y con enlaces internos', () => {
    for (const t of ['riesgo_alto_estudiante', 'riesgo_alto_seguimiento'] as const) {
      expect(CATALOGO[t].categoria).toBe('seguimiento_academico');
      expect(CATALOGO[t].cuerpo).not.toMatch(/\d|@/);
    }
    expect(esEnlaceInterno(ENLACES.seguimientoGestion())).toBe(true);
    expect(esEnlaceInterno(ENLACES.seguimientoDelEstudiante('m1'))).toBe(true);
  });

  it('acepta rutas internas y el enlace nulo', () => {
    expect(enlaceSeguro('/notificaciones')).toBe('/notificaciones');
    expect(enlaceSeguro(null)).toBeNull();
  });

  it('precedencia: la institución manda, la preferencia solo desactiva y sin fila está activo (D-291)', () => {
    expect(debeNotificar(undefined, undefined)).toBe(true);
    expect(debeNotificar(true, undefined)).toBe(true);
    expect(debeNotificar(undefined, true)).toBe(true);
    expect(debeNotificar(true, false)).toBe(false);
    expect(debeNotificar(false, true)).toBe(false);
    expect(debeNotificar(false, undefined)).toBe(false);
    expect(debeNotificar(false, false)).toBe(false);
  });
});
