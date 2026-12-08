import {
  anonimizableAutomaticamente,
  confirmacionValida,
  datosAnonimizados,
  debeEjecutarse,
  esNoAdmitidaODesistida,
  fechaReferencia,
  impedimentosPedido,
  nombreArchivoEliminado,
  postulacionEnCurso,
  postulacionVencida,
  restarAnios,
  restarDias,
  restarMeses,
  SUGERIDOS,
  validarPlazos,
  type DatosCuenta,
  type DatosPostulacion,
  type Plazos,
} from './reglas.js';

const AHORA = new Date('2026-12-07T15:00:00Z');
const hace = (anios: number, extraDias = 0) => new Date(restarAnios(AHORA, anios).getTime() - extraDias * 86_400_000);

function postulacion(cambio: Partial<DatosPostulacion> & { convocatoria?: Partial<DatosPostulacion['convocatoria']> } = {}): DatosPostulacion {
  const { convocatoria, ...resto } = cambio;
  return {
    estado: 'no_admitida',
    enviadaEn: hace(4),
    creadoEn: hace(4),
    ultimoCambioEn: hace(3),
    tieneMatricula: false,
    convocatoria: { estado: 'cerrada', cerradaEn: hace(3), canceladaEn: null, actualizadoEn: hace(3), ...convocatoria },
    ...resto,
  };
}

const sinPlazos: Plazos = { documentosAnios: null, anonimizacionAnios: null, auditoriaAnios: null, sesionesDias: null, notificacionesMeses: null };

describe('validarPlazos (D-401)', () => {
  it('sin plazos (conservar todo) y los valores propuestos de D-394 son válidos', () => {
    expect(validarPlazos(sinPlazos)).toEqual([]);
    expect(validarPlazos(SUGERIDOS)).toEqual([]);
  });

  it('rechaza lo que sale de cada rango y lo que no es entero', () => {
    for (const [clave, malo] of [
      ['documentosAnios', 0],
      ['documentosAnios', 21],
      ['anonimizacionAnios', 21],
      ['auditoriaAnios', 4],
      ['auditoriaAnios', 51],
      ['sesionesDias', 29],
      ['sesionesDias', 3651],
      ['notificacionesMeses', 0],
      ['notificacionesMeses', 121],
      ['sesionesDias', 90.5],
    ] as const) {
      const errores = validarPlazos({ ...sinPlazos, documentosAnios: 2, [clave]: malo });
      expect(errores.length).toBeGreaterThan(0);
    }
    expect(validarPlazos({ ...sinPlazos, auditoriaAnios: 5, sesionesDias: 30, notificacionesMeses: 120, documentosAnios: 20, anonimizacionAnios: 20 })).toEqual([]);
  });

  it('la anonimización nunca ocurre antes que el borrado de los documentos', () => {
    expect(validarPlazos({ ...sinPlazos, documentosAnios: 3, anonimizacionAnios: 2 })).toEqual(['La anonimización no puede ocurrir antes que el borrado de los documentos.']);
    expect(validarPlazos({ ...sinPlazos, documentosAnios: 2, anonimizacionAnios: 2 })).toEqual([]);
    expect(validarPlazos({ ...sinPlazos, documentosAnios: 2, anonimizacionAnios: 5 })).toEqual([]);
    expect(validarPlazos({ ...sinPlazos, anonimizacionAnios: 2 })[0]).toMatch(/plazo de los documentos/);
  });
});

describe('fechas de corte', () => {
  it('resta años, meses (ajustando al último día) y días', () => {
    expect(restarAnios(new Date('2026-12-07T15:00:00Z'), 2).toISOString()).toBe('2024-12-07T15:00:00.000Z');
    expect(restarMeses(new Date('2026-03-31T10:00:00Z'), 1).toISOString()).toBe('2026-02-28T10:00:00.000Z');
    expect(restarMeses(new Date('2026-12-07T10:00:00Z'), 12).toISOString()).toBe('2025-12-07T10:00:00.000Z');
    expect(restarDias(new Date('2026-12-07T00:00:00Z'), 90).toISOString()).toBe('2026-09-08T00:00:00.000Z');
  });
});

describe('debeEjecutarse (D-406)', () => {
  it('no corre antes de las 03:00 de Guayaquil, y corre una sola vez por día local', () => {
    // 07:59 UTC = 02:59 en Guayaquil (UTC-5); 08:00 UTC = 03:00.
    expect(debeEjecutarse(new Date('2026-12-07T07:59:00Z'), null)).toEqual({ ejecutar: false, dia: '2026-12-07' });
    expect(debeEjecutarse(new Date('2026-12-07T08:00:00Z'), null)).toEqual({ ejecutar: true, dia: '2026-12-07' });
    expect(debeEjecutarse(new Date('2026-12-07T20:00:00Z'), '2026-12-07').ejecutar).toBe(false);
    expect(debeEjecutarse(new Date('2026-12-08T08:00:00Z'), '2026-12-07').ejecutar).toBe(true);
  });

  it('el día es el local: a las 02:00 locales del día 8 (07:00 UTC) todavía es el 8 pero antes de la hora', () => {
    expect(debeEjecutarse(new Date('2026-12-08T04:00:00Z'), '2026-12-07')).toEqual({ ejecutar: false, dia: '2026-12-07' });
  });
});

describe('qué cuenta como no admitida o desistida (D-402)', () => {
  it('no admitidas de convocatorias cerradas o canceladas', () => {
    expect(esNoAdmitidaODesistida(postulacion())).toBe(true);
    expect(esNoAdmitidaODesistida(postulacion({ convocatoria: { estado: 'cancelada' } }))).toBe(true);
    // En una convocatoria que sigue en marcha todavía puede cambiar.
    for (const estado of ['abierta', 'preparacion', 'en_curso', 'suspendida', 'programada'] as const) {
      expect(esNoAdmitidaODesistida(postulacion({ convocatoria: { estado } }))).toBe(false);
    }
  });

  it('cualquier estado en una convocatoria cancelada', () => {
    for (const estado of ['borrador', 'recibida', 'en_revision', 'pendiente_correccion', 'validada', 'admitida', 'lista_espera'] as const) {
      expect(esNoAdmitidaODesistida(postulacion({ estado, convocatoria: { estado: 'cancelada' } }))).toBe(true);
    }
  });

  it('admitidas sin matrícula y borradores nunca enviados, en convocatorias cerradas', () => {
    expect(esNoAdmitidaODesistida(postulacion({ estado: 'admitida' }))).toBe(true);
    expect(esNoAdmitidaODesistida(postulacion({ estado: 'borrador', enviadaEn: null }))).toBe(true);
    expect(esNoAdmitidaODesistida(postulacion({ estado: 'borrador', enviadaEn: hace(4) }))).toBe(false);
    for (const estado of ['recibida', 'en_revision', 'pendiente_correccion', 'validada', 'lista_espera'] as const) {
      expect(esNoAdmitidaODesistida(postulacion({ estado }))).toBe(false);
    }
  });

  it('con matrícula, nunca (aunque la convocatoria esté cancelada)', () => {
    expect(esNoAdmitidaODesistida(postulacion({ estado: 'admitida', tieneMatricula: true }))).toBe(false);
    expect(esNoAdmitidaODesistida(postulacion({ tieneMatricula: true, convocatoria: { estado: 'cancelada' } }))).toBe(false);
  });
});

describe('desde cuándo corre el plazo (D-403)', () => {
  it('es la fecha más tardía entre el último cambio de estado y el cierre o la cancelación', () => {
    expect(fechaReferencia(postulacion({ ultimoCambioEn: hace(3, 10), convocatoria: { cerradaEn: hace(3) } }))).toEqual(hace(3));
    expect(fechaReferencia(postulacion({ ultimoCambioEn: hace(2), convocatoria: { cerradaEn: hace(3) } }))).toEqual(hace(2));
    const c = { estado: 'cancelada' as const, canceladaEn: hace(1), cerradaEn: hace(5) };
    expect(fechaReferencia(postulacion({ ultimoCambioEn: hace(4), convocatoria: c }))).toEqual(hace(1));
  });

  it('sin fecha de cierre o cancelación usa la última actualización; sin historial usa la creación', () => {
    expect(fechaReferencia(postulacion({ ultimoCambioEn: null, creadoEn: hace(5), convocatoria: { cerradaEn: null, actualizadoEn: hace(4) } }))).toEqual(hace(4));
    expect(fechaReferencia(postulacion({ ultimoCambioEn: null, creadoEn: hace(1), convocatoria: { cerradaEn: hace(5) } }))).toEqual(hace(1));
  });

  it('vence solo cuando la fecha es anterior al corte', () => {
    const p = postulacion({ ultimoCambioEn: hace(3), convocatoria: { cerradaEn: hace(3) } });
    expect(postulacionVencida(p, hace(2))).toBe(true);
    expect(postulacionVencida(p, hace(3))).toBe(false); // justo en el corte: todavía no
    expect(postulacionVencida(p, hace(4))).toBe(false);
    expect(postulacionVencida(postulacion({ estado: 'validada' }), hace(2))).toBe(false);
  });
});

describe('anonimización automática (D-405)', () => {
  const corte = hace(2);
  const cuenta = (cambio: Partial<DatosCuenta> = {}): DatosCuenta => ({ protegida: false, anonimizadoEn: null, roles: ['postulante'], matriculas: 0, postulaciones: [postulacion()], ...cambio });

  it('alcanza a una cuenta de postulante sin matrícula con todas sus postulaciones vencidas', () => {
    expect(anonimizableAutomaticamente(cuenta(), corte)).toBe(true);
    expect(anonimizableAutomaticamente(cuenta({ postulaciones: [postulacion(), postulacion({ estado: 'admitida' })] }), corte)).toBe(true);
  });

  it('no alcanza a protegidas, ya anonimizadas, con otros roles, con matrícula ni sin postulaciones', () => {
    expect(anonimizableAutomaticamente(cuenta({ protegida: true }), corte)).toBe(false);
    expect(anonimizableAutomaticamente(cuenta({ anonimizadoEn: hace(1) }), corte)).toBe(false);
    expect(anonimizableAutomaticamente(cuenta({ roles: ['postulante', 'tutor'] }), corte)).toBe(false);
    expect(anonimizableAutomaticamente(cuenta({ roles: ['administrador'] }), corte)).toBe(false);
    expect(anonimizableAutomaticamente(cuenta({ roles: [] }), corte)).toBe(false);
    expect(anonimizableAutomaticamente(cuenta({ matriculas: 1 }), corte)).toBe(false);
    expect(anonimizableAutomaticamente(cuenta({ postulaciones: [] }), corte)).toBe(false);
  });

  it('basta una postulación fuera de D-402 o dentro del plazo para conservarla', () => {
    expect(anonimizableAutomaticamente(cuenta({ postulaciones: [postulacion(), postulacion({ estado: 'validada' })] }), corte)).toBe(false);
    expect(anonimizableAutomaticamente(cuenta({ postulaciones: [postulacion(), postulacion({ ultimoCambioEn: hace(1), convocatoria: { cerradaEn: hace(1) } })] }), corte)).toBe(false);
    expect(anonimizableAutomaticamente(cuenta({ postulaciones: [postulacion(), postulacion({ tieneMatricula: true })] }), corte)).toBe(false);
  });
});

describe('formato de la anonimización (D-405)', () => {
  it('sustituye los datos personales por valores neutros y deja la cuenta inactiva y sin contraseña', () => {
    expect(datosAnonimizados('cabc123')).toEqual({
      nombres: 'Persona',
      apellidos: 'anonimizada',
      correo: 'anonimizado-cabc123@anonimizado.invalid',
      numeroIdentificacion: 'ANON-cabc123',
      telefono: '—',
      fechaNacimiento: null,
      direccion: null,
      contrasenaHash: null,
      correoVerificadoEn: null,
      ultimoAccesoEn: null,
      estado: 'inactivo',
    });
  });

  it('el correo anonimizado cumple el CHECK de la base (minúsculas y sin espacios)', () => {
    const { correo } = datosAnonimizados('cmabc9xyz0001');
    expect(correo).toBe(correo.toLowerCase().trim());
  });

  it('el nombre neutro de un archivo eliminado conserva solo la extensión', () => {
    expect(nombreArchivoEliminado('pdf')).toBe('documento-eliminado.pdf');
    expect(nombreArchivoEliminado('JPG')).toBe('documento-eliminado.jpg');
    expect(nombreArchivoEliminado('../x')).toBe('documento-eliminado.x');
    expect(nombreArchivoEliminado('')).toBe('documento-eliminado');
  });
});

describe('pedido de eliminación (D-411): negativas', () => {
  const base = { protegida: false, anonimizadoEn: null, roles: ['postulante'], matriculasVigentes: 0, postulacionesEnCurso: 0 };

  it('una cuenta de postulante sin nada vigente se puede anonimizar', () => {
    expect(impedimentosPedido(base)).toEqual([]);
  });

  it('se niega con cuenta protegida, rol institucional, matrícula vigente, postulación en curso y si ya está anonimizada', () => {
    expect(impedimentosPedido({ ...base, protegida: true }).map((i) => i.codigo)).toEqual(['cuenta-protegida']);
    for (const rol of ['administrador', 'coordinador', 'tutor']) {
      expect(impedimentosPedido({ ...base, roles: ['postulante', rol] }).map((i) => i.codigo)).toEqual(['rol-institucional']);
    }
    expect(impedimentosPedido({ ...base, matriculasVigentes: 1 }).map((i) => i.codigo)).toEqual(['matricula-vigente']);
    expect(impedimentosPedido({ ...base, postulacionesEnCurso: 2 }).map((i) => i.codigo)).toEqual(['postulacion-en-curso']);
    expect(impedimentosPedido({ ...base, anonimizadoEn: AHORA }).map((i) => i.codigo)).toEqual(['ya-anonimizada']);
  });

  it('acumula varios impedimentos con su mensaje en español', () => {
    const r = impedimentosPedido({ ...base, protegida: true, roles: ['administrador'], matriculasVigentes: 1 });
    expect(r.map((i) => i.codigo)).toEqual(['cuenta-protegida', 'rol-institucional', 'matricula-vigente']);
    for (const i of r) expect(i.mensaje.length).toBeGreaterThan(20);
  });

  it('qué es una postulación en curso', () => {
    const p = { estado: 'recibida' as const, tieneMatricula: false, ofertaPendiente: false, convocatoriaEstado: 'abierta' as const };
    for (const estado of ['recibida', 'en_revision', 'pendiente_correccion', 'validada', 'lista_espera'] as const) expect(postulacionEnCurso({ ...p, estado })).toBe(true);
    expect(postulacionEnCurso({ ...p, estado: 'borrador' })).toBe(false);
    expect(postulacionEnCurso({ ...p, estado: 'no_admitida' })).toBe(false);
    expect(postulacionEnCurso({ ...p, estado: 'admitida' })).toBe(true); // admitida y todavía sin matrícula en una convocatoria en marcha
    expect(postulacionEnCurso({ ...p, estado: 'admitida', convocatoriaEstado: 'cerrada' })).toBe(false);
    expect(postulacionEnCurso({ ...p, estado: 'admitida', tieneMatricula: true })).toBe(false);
    expect(postulacionEnCurso({ ...p, convocatoriaEstado: 'cancelada' })).toBe(false);
    expect(postulacionEnCurso({ ...p, estado: 'no_admitida', ofertaPendiente: true })).toBe(true);
  });

  it('la confirmación es la identificación de la persona, sin distinguir mayúsculas ni espacios de los extremos', () => {
    expect(confirmacionValida(' 9912345678 ', '9912345678')).toBe(true);
    expect(confirmacionValida('ab12345', 'AB12345')).toBe(true);
    expect(confirmacionValida('9912345679', '9912345678')).toBe(false);
    expect(confirmacionValida('', '9912345678')).toBe(false);
  });
});
