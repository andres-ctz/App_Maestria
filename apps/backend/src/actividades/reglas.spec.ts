import {
  admiteEntregas,
  calificacionQueCuenta,
  gestionCalificaciones,
  notaDeIntegrante,
  notaResultante,
  notaValida,
  disponibilidad,
  disponibilidadPara,
  edicionPermitida,
  estadoParaEstudiante,
  gestionActividades,
  gestionPlazos,
  intentosPermitidos,
  motivoSinEntrega,
  plazoEfectivo,
  visibleParaEstudiante,
} from './reglas.js';

const pub = new Date('2026-12-10T13:00:00Z');
const ven = new Date('2026-12-20T13:00:00Z');
const publicada = { estado: 'publicada' as const, fechaPublicacion: pub, fechaVencimiento: ven, vencimientoVigente: ven };

describe('disponibilidad (abierta en [publicación, vencimiento))', () => {
  it('borrador, programada, abierta y cerrada, con sus bordes exactos', () => {
    expect(disponibilidad({ ...publicada, estado: 'borrador' }, new Date('2030-01-01'))).toBe('borrador');
    expect(disponibilidad(publicada, new Date(pub.getTime() - 1))).toBe('programada');
    expect(disponibilidad(publicada, pub)).toBe('abierta');
    expect(disponibilidad(publicada, new Date(ven.getTime() - 1))).toBe('abierta');
    expect(disponibilidad(publicada, ven)).toBe('cerrada');
    expect(disponibilidad(publicada, new Date(ven.getTime() + 1))).toBe('cerrada');
  });
  it('solo abierta y cerrada son visibles para el estudiante', () => {
    expect(['borrador', 'programada', 'abierta', 'cerrada'].map((d) => visibleParaEstudiante(d as never))).toEqual([false, false, true, true]);
  });
});

describe('plazo e intentos', () => {
  it('sin concesiones el plazo efectivo es el vencimiento vigente y los intentos los de la actividad', () => {
    expect(plazoEfectivo(publicada)).toBe(ven);
    expect(plazoEfectivo(publicada, [])).toBe(ven);
    expect(intentosPermitidos({ intentosMaximos: 3 }, null)).toBe(3);
  });
  it('D-174: el plazo efectivo es el MÁXIMO entre el vigente y las concesiones; nada se acorta', () => {
    const antes = new Date(ven.getTime() - 86_400_000);
    const despues = new Date(ven.getTime() + 86_400_000);
    const muchoDespues = new Date(ven.getTime() + 5 * 86_400_000);
    expect(plazoEfectivo(publicada, [antes])).toBe(ven);
    expect(plazoEfectivo(publicada, [despues])).toBe(despues);
    expect(plazoEfectivo(publicada, [despues, muchoDespues, antes])).toBe(muchoDespues);
    // Tras una reapertura «para todos» el vigente sube y las concesiones menores no lo acortan.
    expect(plazoEfectivo({ vencimientoVigente: muchoDespues }, [despues])).toBe(muchoDespues);
  });
  it('D-170: el plazo cambia la disponibilidad del sujeto pero no los intentos', () => {
    const despues = new Date(ven.getTime() + 86_400_000);
    expect(disponibilidad(publicada, ven)).toBe('cerrada');
    expect(disponibilidadPara(publicada, despues, ven)).toBe('abierta');
    expect(intentosPermitidos({ intentosMaximos: 2 }, { id: 'e' })).toBe(2);
  });
});

describe('disponibilidadPara (bordes del plazo del sujeto)', () => {
  const plazo = new Date('2026-12-25T13:00:00Z');
  it('borrador, programada, abierta y cerrada', () => {
    expect(disponibilidadPara({ estado: 'borrador', fechaPublicacion: pub }, plazo, new Date('2030-01-01'))).toBe('borrador');
    expect(disponibilidadPara(publicada, plazo, new Date(pub.getTime() - 1))).toBe('programada');
    expect(disponibilidadPara(publicada, plazo, pub)).toBe('abierta');
    expect(disponibilidadPara(publicada, plazo, new Date(plazo.getTime() - 1))).toBe('abierta');
    expect(disponibilidadPara(publicada, plazo, plazo)).toBe('cerrada');
  });
});

describe('gestión de plazos (fase C)', () => {
  it('solo con el curso En curso se piden y resuelven; Cancelado sin acceso', () => {
    const g = (['borrador', 'programada', 'abierta', 'preparacion', 'en_curso', 'suspendida', 'cerrada', 'cancelada'] as const).map(gestionPlazos);
    expect(g).toEqual(['lectura', 'lectura', 'lectura', 'lectura', 'gestion', 'lectura', 'lectura', 'sin_acceso']);
  });
});

describe('estado para el estudiante (D-139)', () => {
  it('pendiente, entregada y vencida', () => {
    expect(estadoParaEstudiante('abierta', 0)).toBe('pendiente');
    expect(estadoParaEstudiante('abierta', 1)).toBe('entregada');
    expect(estadoParaEstudiante('cerrada', 2)).toBe('entregada');
    expect(estadoParaEstudiante('cerrada', 0)).toBe('vencida');
  });
});

describe('edición (D-143, D-153)', () => {
  it('borrador: todo libre y sin motivo', () => {
    expect(edicionPermitida({ ...publicada, estado: 'borrador' }, pub, false)).toMatchObject({ libre: true, motivoObligatorio: false, fechas: true, modalidadYConjunto: true, bajarIntentos: true });
  });
  it('programada: libre pero ya con motivo', () => {
    expect(edicionPermitida(publicada, new Date(pub.getTime() - 1), true)).toMatchObject({ libre: true, motivoObligatorio: true, fechas: true });
  });
  it('visible sin intentos: sin fechas; modalidad, conjunto e intentos aún se pueden', () => {
    expect(edicionPermitida(publicada, pub, false)).toMatchObject({ libre: false, motivoObligatorio: true, fechas: false, modalidadYConjunto: true, bajarIntentos: true });
  });
  it('visible con intentos: tampoco modalidad, conjunto ni bajar intentos; los textos siempre', () => {
    expect(edicionPermitida(publicada, ven, true)).toMatchObject({ fechas: false, modalidadYConjunto: false, bajarIntentos: false, textos: true });
  });
});

describe('estado del curso (D-140)', () => {
  it('gestión, lectura y sin acceso', () => {
    const g = (['borrador', 'programada', 'abierta', 'preparacion', 'en_curso', 'suspendida', 'cerrada', 'cancelada'] as const).map(gestionActividades);
    expect(g).toEqual(['gestion', 'gestion', 'gestion', 'gestion', 'gestion', 'lectura', 'lectura', 'sin_acceso']);
  });
  it('solo En curso admite entregas', () => {
    expect((['abierta', 'preparacion', 'en_curso', 'suspendida', 'cerrada', 'cancelada'] as const).filter(admiteEntregas)).toEqual(['en_curso']);
  });
  it('motivo por el que no se entrega', () => {
    expect(motivoSinEntrega('abierta', 'en_curso', 0, 2)).toBeNull();
    expect(motivoSinEntrega('abierta', 'en_curso', 2, 2)).toBe('intentos-agotados');
    expect(motivoSinEntrega('abierta', 'preparacion', 0, 2)).toBe('curso-no-iniciado');
    expect(motivoSinEntrega('abierta', 'suspendida', 0, 2)).toBe('curso-solo-lectura');
    expect(motivoSinEntrega('cerrada', 'en_curso', 0, 2)).toBe('cerrada');
  });
});

describe('calificación (fase B)', () => {
  it('D-166: se califica En curso y Finalizado; Suspendido solo consulta; Cancelado sin acceso', () => {
    expect(gestionCalificaciones('en_curso')).toBe('gestion');
    expect(gestionCalificaciones('cerrada')).toBe('gestion');
    expect(gestionCalificaciones('suspendida')).toBe('lectura');
    expect(gestionCalificaciones('cancelada')).toBe('sin_acceso');
  });

  it('D-163: notas de 0 a 100 con hasta 2 decimales', () => {
    for (const ok of [0, 70, 100, 85.5, 99.99, 0.01]) expect(notaValida(ok)).toBe(true);
    for (const mal of [-1, 100.01, 85.555, Number.NaN, Infinity, '80', null]) expect(notaValida(mal)).toBe(false);
  });

  it('§10.6: la resultante resta la penalización sin bajar de 0 ni arrastrar errores de coma flotante', () => {
    expect(notaResultante(85.5, 10)).toBe(75.5);
    expect(notaResultante(0.3, 0.1)).toBe(0.2);
    expect(notaResultante(5, 20)).toBe(0);
  });

  it('D-160: cuenta la entrega real más antigua; «Sin entrega» solo si no hay otra', () => {
    const a = { calificacionId: 'a', sinEntrega: false, enviadoEn: new Date('2026-12-01T10:00:00Z') };
    const b = { calificacionId: 'b', sinEntrega: false, enviadoEn: new Date('2026-12-02T10:00:00Z') };
    const s = { calificacionId: 's', sinEntrega: true, enviadoEn: null };
    expect(calificacionQueCuenta([b, a])?.calificacionId).toBe('a');
    expect(calificacionQueCuenta([s, b])?.calificacionId).toBe('b');
    expect(calificacionQueCuenta([s])?.calificacionId).toBe('s');
    expect(calificacionQueCuenta([])).toBeNull();
  });

  it('D-167: el ajuste individual sustituye a la nota del grupo', () => {
    expect(notaDeIntegrante(80, null)).toBe(80);
    expect(notaDeIntegrante(80, 65)).toBe(65);
  });
});
