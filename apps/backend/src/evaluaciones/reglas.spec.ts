import {
  bloqueoDePublicacion,
  configAdjuntos,
  disponibilidadEvaluacion,
  esAbierta,
  estadoDeEstudiante,
  maximoDeTexto,
  puntosEfectivos,
  puntosManualValidos,
  respondidaDe,
  resumirPuntos,
  edicionPermitida,
  gestionEvaluaciones,
  intentoVencido,
  limiteDelIntento,
  motivoSinAvance,
  motivoSinInicio,
  notaSobre100,
  obligatoriasSinResponder,
  origenDeCierreAutomatico,
  puedeEnviar,
  correctasVisibles,
  puedeResponder,
  puntuarCerrada,
  revisionVisible,
  sumarPuntos,
  visibleParaEstudiante,
} from './reglas.js';

const pub = new Date('2026-12-10T13:00:00Z');
const apertura = new Date('2026-12-11T13:00:00Z');
const cierre = new Date('2026-12-11T15:00:00Z');
const publicada = { estado: 'publicada' as const, fechaPublicacion: pub, fechaApertura: apertura, cierreVigente: cierre };

describe('disponibilidad (abierta en [apertura, cierre general))', () => {
  it('borrador, programada, abierta y cerrada, con sus bordes exactos', () => {
    expect(disponibilidadEvaluacion({ ...publicada, estado: 'borrador' }, new Date('2030-01-01'))).toBe('borrador');
    expect(disponibilidadEvaluacion(publicada, new Date(apertura.getTime() - 1))).toBe('programada');
    expect(disponibilidadEvaluacion(publicada, apertura)).toBe('abierta');
    expect(disponibilidadEvaluacion(publicada, new Date(cierre.getTime() - 1))).toBe('abierta');
    expect(disponibilidadEvaluacion(publicada, cierre)).toBe('cerrada');
  });
  it('el estudiante la ve publicada y desde su fecha de publicación, aunque aún no abra (D-189)', () => {
    expect(visibleParaEstudiante(publicada, new Date(pub.getTime() - 1))).toBe(false);
    expect(visibleParaEstudiante(publicada, pub)).toBe(true);
    expect(visibleParaEstudiante({ ...publicada, estado: 'borrador' }, apertura)).toBe(false);
  });
});

describe('límite del intento (§11.5, D-192)', () => {
  it('es el menor entre inicio + duración y el cierre general', () => {
    const inicio = new Date('2026-12-11T13:30:00Z');
    expect(limiteDelIntento(inicio, 30, cierre).toISOString()).toBe('2026-12-11T14:00:00.000Z');
    expect(limiteDelIntento(inicio, 120, cierre).toISOString()).toBe(cierre.toISOString());
  });
  it('sin margen: en el instante del límite el intento ya venció', () => {
    const limite = new Date('2026-12-11T14:00:00Z');
    expect(intentoVencido(limite, new Date(limite.getTime() - 1))).toBe(false);
    expect(intentoVencido(limite, limite)).toBe(true);
  });
  it('el origen del cierre automático es el cierre general o el tiempo', () => {
    expect(origenDeCierreAutomatico(cierre, cierre)).toBe('cierre_general');
    expect(origenDeCierreAutomatico(new Date(cierre.getTime() - 60_000), cierre)).toBe('tiempo');
  });
});

describe('puntuación de preguntas cerradas (D-193)', () => {
  it('selección única y verdadero/falso: exacta', () => {
    expect(puntuarCerrada('seleccion_unica', ['a'], ['a'], 2)).toEqual({ puntos: 2, correcta: true });
    expect(puntuarCerrada('seleccion_unica', ['a'], ['b'], 2)).toEqual({ puntos: 0, correcta: false });
    expect(puntuarCerrada('verdadero_falso', ['v'], ['v'], 1.5)).toEqual({ puntos: 1.5, correcta: true });
    expect(puntuarCerrada('verdadero_falso', ['v'], [], 1.5)).toEqual({ puntos: 0, correcta: false });
  });
  it('selección múltiple: todo o nada', () => {
    expect(puntuarCerrada('seleccion_multiple', ['a', 'b'], ['b', 'a'], 3)).toEqual({ puntos: 3, correcta: true });
    expect(puntuarCerrada('seleccion_multiple', ['a', 'b'], ['a'], 3)).toEqual({ puntos: 0, correcta: false });
    expect(puntuarCerrada('seleccion_multiple', ['a', 'b'], ['a', 'b', 'c'], 3)).toEqual({ puntos: 0, correcta: false });
    expect(puntuarCerrada('seleccion_multiple', ['a', 'b'], [], 3)).toEqual({ puntos: 0, correcta: false });
  });
});

describe('nota sobre 100 (D-195)', () => {
  it('puntos obtenidos / posibles × 100, con centésimas', () => {
    expect(notaSobre100(7, 10)).toBe(70);
    expect(notaSobre100(1, 3)).toBe(33.33);
    expect(notaSobre100(2, 3)).toBe(66.67);
    expect(notaSobre100(10, 10)).toBe(100);
    expect(notaSobre100(0, 10)).toBe(0);
    expect(notaSobre100(0.1 + 0.2, 1)).toBe(30);
    expect(notaSobre100(1, 0)).toBe(0);
  });
  it('suma puntos sin arrastrar errores de coma flotante', () => {
    expect(sumarPuntos([0.1, 0.2, 0.7])).toBe(1);
  });
});

describe('envío y navegación (D-191)', () => {
  const preguntas = [
    { ordenMostrado: 1, obligatoria: true, respondida: true },
    { ordenMostrado: 2, obligatoria: true, respondida: false },
    { ordenMostrado: 3, obligatoria: false, respondida: false },
  ];
  it('el envío manual exige las obligatorias respondidas', () => {
    expect(obligatoriasSinResponder(preguntas)).toEqual([2]);
    expect(puedeEnviar(preguntas)).toBe(false);
    expect(puedeEnviar(preguntas.map((p) => ({ ...p, respondida: true })))).toBe(true);
  });
  it('en la navegación secuencial solo se responde la pregunta actual', () => {
    expect(puedeResponder('libre', 1, 3)).toBe(true);
    expect(puedeResponder('secuencial', 2, 2)).toBe(true);
    expect(puedeResponder('secuencial', 2, 1)).toBe(false);
    expect(puedeResponder('secuencial', 2, 3)).toBe(false);
  });
  it('una obligatoria sin responder impide avanzar; la última pregunta no avanza', () => {
    expect(motivoSinAvance('secuencial', preguntas[1]!, 3)).toBe('obligatoria-sin-responder');
    expect(motivoSinAvance('secuencial', preguntas[0]!, 3)).toBeNull();
    expect(motivoSinAvance('secuencial', preguntas[2]!, 3)).toBe('ultima-pregunta');
    expect(motivoSinAvance('libre', preguntas[0]!, 3)).toBe('navegacion-libre');
  });
});

describe('revisión del estudiante (D-196)', () => {
  it('nada antes de finalizar; al_enviar al finalizar; al_cierre con el cierre general pasado; al_publicar y nunca, ocultos en la fase A', () => {
    expect(revisionVisible('al_enviar', false, 'abierta')).toBe(false);
    expect(revisionVisible('al_enviar', true, 'abierta')).toBe(true);
    expect(revisionVisible('al_cierre', true, 'abierta')).toBe(false);
    expect(revisionVisible('al_cierre', true, 'cerrada')).toBe(true);
    expect(revisionVisible('al_publicar', true, 'cerrada')).toBe(false);
    expect(revisionVisible('nunca', true, 'cerrada')).toBe(false);
  });
});

describe('correctas con «al enviar» (D-205)', () => {
  it('solo sin más intentos posibles: agotados sin intento en curso, o la evaluación ya cerró', () => {
    const quedan = { usados: 1, maximos: 2, enCurso: false };
    expect(correctasVisibles('al_enviar', false, 'cerrada', quedan)).toBe(false);
    expect(correctasVisibles('al_enviar', true, 'abierta', quedan)).toBe(false);
    expect(correctasVisibles('al_enviar', true, 'abierta', { usados: 2, maximos: 2, enCurso: true })).toBe(false);
    expect(correctasVisibles('al_enviar', true, 'abierta', { usados: 2, maximos: 2, enCurso: false })).toBe(true);
    expect(correctasVisibles('al_enviar', true, 'cerrada', quedan)).toBe(true);
    expect(correctasVisibles('al_cierre', true, 'abierta', { usados: 2, maximos: 2, enCurso: false })).toBe(false);
    expect(correctasVisibles('al_cierre', true, 'cerrada', quedan)).toBe(true);
    expect(correctasVisibles('nunca', true, 'cerrada', quedan)).toBe(false);
  });
});

describe('edición y estado del curso (D-184)', () => {
  it('antes de ser visible todo se edita; después, motivo obligatorio y fechas y estructura bloqueadas con intentos', () => {
    const antes = edicionPermitida(publicada, new Date(pub.getTime() - 1), false);
    expect(antes).toMatchObject({ libre: true, fechas: true, estructura: true, motivoObligatorio: true });
    const despues = edicionPermitida(publicada, apertura, true);
    expect(despues).toMatchObject({ libre: false, fechas: false, estructura: false, bajarIntentos: false });
    expect(edicionPermitida({ ...publicada, estado: 'borrador' }, apertura, false).motivoObligatorio).toBe(false);
  });
  it('se gestiona En preparación o En curso; Suspendido y Finalizado, lectura; Cancelado, sin acceso', () => {
    expect(['borrador', 'en_curso', 'cerrada', 'suspendida', 'cancelada'].map((e) => gestionEvaluaciones(e as never))).toEqual(['gestion', 'gestion', 'lectura', 'lectura', 'sin_acceso']);
  });
  it('solo se inicia con el curso En curso, la evaluación abierta e intentos disponibles', () => {
    expect(motivoSinInicio('abierta', 'en_curso', 0, 2)).toBeNull();
    expect(motivoSinInicio('programada', 'en_curso', 0, 2)).toBe('programada');
    expect(motivoSinInicio('cerrada', 'en_curso', 0, 2)).toBe('cerrada');
    expect(motivoSinInicio('abierta', 'en_curso', 2, 2)).toBe('intentos-agotados');
    expect(motivoSinInicio('abierta', 'abierta', 0, 2)).toBe('curso-no-iniciado');
    expect(motivoSinInicio('abierta', 'suspendida', 0, 2)).toBe('curso-solo-lectura');
    expect(motivoSinInicio('abierta', 'cerrada', 0, 2)).toBe('curso-solo-lectura');
  });
});

describe('revisión con «al publicar» (D-196, D-197, D-213)', () => {
  it('al_publicar solo se ve con el intento finalizado y las calificaciones publicadas', () => {
    expect(revisionVisible('al_publicar', true, 'cerrada', false)).toBe(false);
    expect(revisionVisible('al_publicar', true, 'cerrada', true)).toBe(true);
    expect(revisionVisible('al_publicar', false, 'cerrada', true)).toBe(false);
    expect(revisionVisible('nunca', true, 'cerrada', true)).toBe(false);
  });
  it('las correctas con «al publicar» siguen la misma regla; D-205 no cambia con «al enviar»', () => {
    const quedan = { usados: 1, maximos: 2, enCurso: false };
    expect(correctasVisibles('al_publicar', true, 'cerrada', quedan, false)).toBe(false);
    expect(correctasVisibles('al_publicar', true, 'cerrada', quedan, true)).toBe(true);
    expect(correctasVisibles('al_enviar', true, 'abierta', quedan, true)).toBe(false);
  });
});

describe('preguntas abiertas (D-194, D-210)', () => {
  it('corta y larga son abiertas; la cerrada no', () => {
    expect(['respuesta_corta', 'respuesta_larga', 'seleccion_unica', 'verdadero_falso'].map((t) => esAbierta(t as never))).toEqual([true, true, false, false]);
    expect(maximoDeTexto('respuesta_corta')).toBe(500);
    expect(maximoDeTexto('respuesta_larga')).toBe(20_000);
  });
  it('una abierta está respondida con texto no vacío o con un adjunto vigente; una cerrada, con opciones', () => {
    expect(respondidaDe('respuesta_corta', { texto: 'Quito' })).toBe(true);
    expect(respondidaDe('respuesta_corta', { texto: '   ' })).toBe(false);
    expect(respondidaDe('respuesta_larga', { texto: null, adjuntosVigentes: 1 })).toBe(true);
    expect(respondidaDe('respuesta_larga', { texto: null, adjuntosVigentes: 0 })).toBe(false);
    expect(respondidaDe('respuesta_larga', null)).toBe(false);
    expect(respondidaDe('seleccion_unica', { opcionesElegidas: ['a'] })).toBe(true);
    expect(respondidaDe('seleccion_unica', { opcionesElegidas: [], texto: 'x' })).toBe(false);
  });
  it('los adjuntos fijos de la versión solo existen si la pregunta los permite', () => {
    expect(configAdjuntos({ permiteAdjuntos: false, formatosAdjuntos: [], tamanoMaximoMb: null, maxAdjuntos: null })).toBeNull();
    expect(configAdjuntos({ permiteAdjuntos: true, formatosAdjuntos: ['pdf'], tamanoMaximoMb: 5, maxAdjuntos: 2 })).toEqual({ formatos: ['pdf'], tamanoMaximoMb: 5, maxArchivos: 2 });
  });
});

describe('puntos efectivos y nota final (D-195, D-199)', () => {
  it('la puntuación manual manda sobre la automática; sin ninguna, queda pendiente', () => {
    expect(puntosEfectivos({ manual: 3, automatico: 1 })).toBe(3);
    expect(puntosEfectivos({ manual: 0, automatico: 1 })).toBe(0);
    expect(puntosEfectivos({ manual: null, automatico: 1 })).toBe(1);
    expect(puntosEfectivos({ manual: null, automatico: null })).toBeNull();
  });
  it('con pendientes no hay nota final y la parcial los cuenta como 0; sin pendientes la final es la nota sobre 100', () => {
    const parcial = resumirPuntos([
      { puntos: 2, manual: null, automatico: 2 },
      { puntos: 3, manual: null, automatico: null },
    ]);
    expect(parcial).toMatchObject({ obtenidos: 2, posibles: 5, pendientes: 1, notaFinal: null, notaParcial: 40 });
    const final = resumirPuntos([
      { puntos: 2, manual: null, automatico: 2 },
      { puntos: 3, manual: 1.5, automatico: null },
    ]);
    expect(final).toMatchObject({ obtenidos: 3.5, posibles: 5, pendientes: 0, notaFinal: 70, notaParcial: 70 });
    // Una abierta sin responder vale 0 (no es pendiente) y un ajuste manual puede subir una cerrada.
    expect(resumirPuntos([{ puntos: 4, manual: 4, automatico: 0 }, { puntos: 1, manual: null, automatico: 0 }])).toMatchObject({ pendientes: 0, notaFinal: 80 });
  });
  it('los puntos manuales van de 0 a los de la pregunta, con hasta 2 decimales', () => {
    expect(puntosManualValidos(0, 5)).toBe(true);
    expect(puntosManualValidos(5, 5)).toBe(true);
    expect(puntosManualValidos(2.25, 5)).toBe(true);
    expect(puntosManualValidos(5.01, 5)).toBe(false);
    expect(puntosManualValidos(-0.01, 5)).toBe(false);
    expect(puntosManualValidos(1.234, 5)).toBe(false);
    expect(puntosManualValidos(Number.NaN, 5)).toBe(false);
    expect(puntosManualValidos('3', 5)).toBe(false);
  });
});

describe('estado del estudiante y bloqueos de la publicación (D-211, D-212, D-216)', () => {
  const base = { calificacion: null, enCurso: false, finalizados: 0, pendientesDelUltimo: 0 };
  it('sin rendir, en curso, por revisar, sin calificar, calificada y No rendida', () => {
    expect(estadoDeEstudiante(base)).toBe('sin_rendir');
    expect(estadoDeEstudiante({ ...base, enCurso: true })).toBe('en_curso');
    expect(estadoDeEstudiante({ ...base, finalizados: 1, pendientesDelUltimo: 2 })).toBe('por_revisar');
    expect(estadoDeEstudiante({ ...base, finalizados: 1 })).toBe('sin_calificar');
    expect(estadoDeEstudiante({ ...base, finalizados: 1, calificacion: { noRendida: false } })).toBe('calificada');
    expect(estadoDeEstudiante({ ...base, calificacion: { noRendida: true } })).toBe('no_rendida');
  });
  it('se publica solo con la evaluación publicada y cerrada, sin intentos en curso, con todos calificados y al menos una calificación', () => {
    const ok = { estado: 'publicada' as const, publicadasEn: null, disponibilidad: 'cerrada' as const, enCurso: 0, sinCalificar: 0, calificaciones: 3 };
    expect(bloqueoDePublicacion(ok)).toBeNull();
    expect(bloqueoDePublicacion({ ...ok, estado: 'borrador' })).toBe('no-publicada');
    expect(bloqueoDePublicacion({ ...ok, publicadasEn: new Date() })).toBe('ya-publicadas');
    expect(bloqueoDePublicacion({ ...ok, disponibilidad: 'abierta' })).toBe('evaluacion-no-cerrada');
    expect(bloqueoDePublicacion({ ...ok, enCurso: 1 })).toBe('intentos-en-curso');
    expect(bloqueoDePublicacion({ ...ok, sinCalificar: 2 })).toBe('estudiantes-sin-calificar');
    expect(bloqueoDePublicacion({ ...ok, calificaciones: 0 })).toBe('sin-calificaciones');
  });
});
