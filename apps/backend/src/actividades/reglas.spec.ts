import {
  admiteEntregas,
  disponibilidad,
  edicionPermitida,
  estadoParaEstudiante,
  gestionActividades,
  intentosPermitidos,
  motivoSinEntrega,
  plazoEfectivo,
  visibleParaEstudiante,
} from './reglas.js';

const pub = new Date('2026-12-10T13:00:00Z');
const ven = new Date('2026-12-20T13:00:00Z');
const publicada = { estado: 'publicada' as const, fechaPublicacion: pub, fechaVencimiento: ven };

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
  it('en la fase A el plazo efectivo es el vencimiento y los intentos los de la actividad', () => {
    expect(plazoEfectivo(publicada, { id: 'e' })).toBe(ven);
    expect(intentosPermitidos({ intentosMaximos: 3 }, null)).toBe(3);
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
