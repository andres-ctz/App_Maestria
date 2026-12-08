import {
  bloqueoDePublicacion,
  cierreEfectivo,
  cierresFuturos,
  disponibilidadParaEstudiante,
  duracionEfectiva,
  limiteAmpliado,
  clasificarRespuesta,
  errorDeEstructura,
  ranking,
  resumirPregunta,
  sortear,
  totalesDeEvaluacion,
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
  it('un límite anterior a inicio + duración lo puso un cierre, aunque luego se reabriera (cierre tardío)', () => {
    const reabierto = new Date(cierre.getTime() + 86_400_000);
    const finDeDuracion = new Date(cierre.getTime() + 20 * 60_000);
    expect(origenDeCierreAutomatico(cierre, reabierto, finDeDuracion)).toBe('cierre_general');
    expect(origenDeCierreAutomatico(finDeDuracion, reabierto, finDeDuracion)).toBe('tiempo');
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
  it('una evaluación invalidada no se inicia, aunque esté abierta (D-260)', () => {
    expect(motivoSinInicio('abierta', 'en_curso', 0, 2, true)).toBe('invalidada');
    expect(motivoSinInicio('cerrada', 'en_curso', 2, 2, true)).toBe('invalidada');
  });
  it('«al cierre» y «al publicar» usan la disponibilidad global; «al enviar», la del estudiante (D-260)', () => {
    const agotado = { usados: 1, maximos: 1, enCurso: false };
    // El estudiante ya cerró (cierre propio), pero otro tiene más plazo: al_cierre aún no se revela.
    expect(correctasVisibles('al_cierre', true, 'cerrada', agotado, false, 'abierta')).toBe(false);
    expect(correctasVisibles('al_cierre', true, 'cerrada', agotado, false, 'cerrada')).toBe(true);
    expect(correctasVisibles('al_enviar', true, 'cerrada', agotado, false, 'abierta')).toBe(true);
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

// ================================================================================ preguntas al azar y estadísticas (fase C)

describe('totales de la evaluación (fijas + suma de cantidades, D-236)', () => {
  it('cuenta lo que ve el estudiante y suma los puntos de cada pregunta que sale', () => {
    expect(totalesDeEvaluacion({ fijas: [{ puntos: 2 }, { puntos: 1.5 }], grupos: [{ cantidad: 3, puntos: 0.1 }, { cantidad: 2, puntos: 4 }] })).toEqual({ totalPreguntas: 7, puntosTotales: 11.8 });
    expect(totalesDeEvaluacion({ fijas: [], grupos: [] })).toEqual({ totalPreguntas: 0, puntosTotales: 0 });
  });
});

describe('estructura: grupos y topes (D-190, D-236)', () => {
  const grupo = (cantidad: number, disponibles: number) => ({ cantidad, puntos: 1, disponibles });
  it('acepta una estructura válida y rechaza cantidades fuera de 1–100 o no enteras', () => {
    expect(errorDeEstructura({ fijas: [{ puntos: 1 }], grupos: [grupo(2, 5)] })).toBeNull();
    expect(errorDeEstructura({ fijas: [], grupos: [grupo(0, 5)] })).toBe('grupo-cantidad-invalida');
    expect(errorDeEstructura({ fijas: [], grupos: [grupo(101, 200)] })).toBe('grupo-cantidad-invalida');
    expect(errorDeEstructura({ fijas: [], grupos: [grupo(1.5, 5)] })).toBe('grupo-cantidad-invalida');
  });
  it('un grupo necesita al menos tantas preguntas como sortea (también justo las que sortea)', () => {
    expect(errorDeEstructura({ fijas: [], grupos: [grupo(3, 2)] })).toBe('grupo-insuficiente');
    expect(errorDeEstructura({ fijas: [], grupos: [grupo(3, 3)] })).toBeNull();
  });
  it('lo que ve el estudiante no pasa de 100 y entre los grupos no hay más de 300 preguntas', () => {
    const fijas = (n: number) => Array.from({ length: n }, () => ({ puntos: 1 }));
    expect(errorDeEstructura({ fijas: fijas(60), grupos: [grupo(40, 100)] })).toBeNull();
    expect(errorDeEstructura({ fijas: fijas(61), grupos: [grupo(40, 100)] })).toBe('demasiadas-preguntas');
    expect(errorDeEstructura({ fijas: [], grupos: [grupo(10, 150), grupo(10, 150)] })).toBeNull();
    expect(errorDeEstructura({ fijas: [], grupos: [grupo(10, 150), grupo(10, 151)] })).toBe('demasiadas-en-grupos');
  });
});

describe('sorteo de un grupo (Fisher–Yates parcial)', () => {
  it('con el azar simulado elige siempre la misma selección, sin repetir y sin alterar el origen', () => {
    const origen = ['a', 'b', 'c', 'd', 'e'];
    // azar(n) = n - 1: en cada paso intercambia con el último disponible (a↔e y luego b↔a).
    expect(sortear(origen, 2, (n) => n - 1)).toEqual(['e', 'a']);
    // azar(n) = 0: no mueve nada, salen los primeros.
    expect(sortear(origen, 3, () => 0)).toEqual(['a', 'b', 'c']);
    expect(origen).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
  it('pide al azar un entero dentro del rango que queda y acota la cantidad', () => {
    const pedidos: number[] = [];
    sortear([1, 2, 3, 4], 3, (n) => (pedidos.push(n), 0));
    expect(pedidos).toEqual([4, 3, 2]);
    expect(sortear([1, 2], 5, () => 0)).toEqual([1, 2]);
    expect(sortear([1, 2], 0)).toEqual([]);
  });
  it('con el azar real devuelve elementos distintos del origen', () => {
    const origen = Array.from({ length: 30 }, (_, i) => i);
    for (let k = 0; k < 20; k += 1) {
      const s = sortear(origen, 10);
      expect(new Set(s).size).toBe(10);
      expect(s.every((x) => origen.includes(x))).toBe(true);
    }
  });
});

describe('clasificación de una respuesta (D-241)', () => {
  it('correcta con puntos completos, parcial entre 0 y los completos, incorrecta con 0, sin responder y por revisar', () => {
    expect(clasificarRespuesta({ respondida: true, efectivo: 2, posibles: 2 })).toBe('correcta');
    expect(clasificarRespuesta({ respondida: true, efectivo: 1.99, posibles: 2 })).toBe('parcial');
    expect(clasificarRespuesta({ respondida: true, efectivo: 0, posibles: 2 })).toBe('incorrecta');
    expect(clasificarRespuesta({ respondida: false, efectivo: 0, posibles: 2 })).toBe('sin_responder');
    expect(clasificarRespuesta({ respondida: true, efectivo: null, posibles: 2 })).toBe('por_revisar');
  });
});

describe('resumen por pregunta y orden de «más errores / más aciertos»', () => {
  it('cuenta por clase, promedia los puntos definidos y calcula las tasas sobre las evaluadas (sin las por revisar)', () => {
    const r = resumirPregunta([
      { respondida: true, efectivo: 2, posibles: 2, cuantas: 3 },
      { respondida: true, efectivo: 1, posibles: 2, cuantas: 1 },
      { respondida: true, efectivo: 0, posibles: 2, cuantas: 2 },
      { respondida: false, efectivo: 0, posibles: 2, cuantas: 1 },
      { respondida: true, efectivo: null, posibles: 2, cuantas: 5 },
    ]);
    expect(r).toMatchObject({ presentada: 12, correctas: 3, parciales: 1, incorrectas: 2, sinResponder: 1, porRevisar: 5 });
    // Puntos definidos: 3×2 + 1×1 + 2×0 + 1×0 = 7 sobre 7 respuestas.
    expect(r.puntosMedios).toBe(1);
    // Evaluadas = 12 − 5 = 7.
    expect(r.tasaAcierto).toBe(0.4286);
    expect(r.tasaError).toBe(0.4286);
  });
  it('sin evaluadas no hay tasas ni promedio', () => {
    expect(resumirPregunta([])).toMatchObject({ presentada: 0, tasaAcierto: null, tasaError: null, puntosMedios: null });
    expect(resumirPregunta([{ respondida: true, efectivo: null, posibles: 1, cuantas: 2 }])).toMatchObject({ presentada: 2, porRevisar: 2, tasaAcierto: null, puntosMedios: null });
  });
  const p = (id: string, correctas: number, incorrectas: number, sinResponder = 0) => ({ id, ...resumirPregunta([{ respondida: true, efectivo: 1, posibles: 1, cuantas: correctas }, { respondida: true, efectivo: 0, posibles: 1, cuantas: incorrectas }, { respondida: false, efectivo: 0, posibles: 1, cuantas: sinResponder }]) });
  it('ordena por tasa y no por conteo, con empate por más evaluadas y luego por orden; solo entran las que tienen errores (o aciertos)', () => {
    const lista = [p('a', 1, 9), p('b', 50, 50), p('c', 0, 3), p('d', 10, 0), p('e', 0, 0), p('f', 2, 2)];
    // Tasas de error: a 0.9, b 0.5, c 1, d 0, e (sin presentadas) nula, f 0.5.
    expect(ranking(lista, 'errores').map((x) => x.id)).toEqual(['c', 'a', 'b', 'f']);
    // Tasas de acierto: a 0.1, b 0.5, c 0, d 1, f 0.5.
    expect(ranking(lista, 'aciertos').map((x) => x.id)).toEqual(['d', 'b', 'f', 'a']);
  });
  it('limita a cinco', () => {
    const lista = Array.from({ length: 8 }, (_, i) => p(`p${i}`, i, 10 - i));
    expect(ranking(lista, 'errores')).toHaveLength(5);
    expect(ranking(lista, 'errores')[0]!.id).toBe('p0');
  });
});

// ================================================================================ fase D: plazos (D-245…D-248, D-254)

describe('plazos por estudiante (fase D)', () => {
  const t = (iso: string) => new Date(iso);
  const nuevo = t('2026-12-12T15:00:00Z');

  it('cierreEfectivo: el mayor entre el cierre general y las fechas concedidas; nunca acorta (D-174)', () => {
    expect(cierreEfectivo(publicada)).toEqual(cierre);
    expect(cierreEfectivo(publicada, [])).toEqual(cierre);
    expect(cierreEfectivo(publicada, [nuevo])).toEqual(nuevo);
    expect(cierreEfectivo(publicada, [t('2026-12-11T10:00:00Z')])).toEqual(cierre);
    expect(cierreEfectivo(publicada, [nuevo, t('2026-12-13T00:00:00Z'), t('2026-12-11T20:00:00Z')])).toEqual(t('2026-12-13T00:00:00Z'));
  });

  it('duracionEfectiva: suma la MAYOR concesión de tiempo, no todas (D-246)', () => {
    expect(duracionEfectiva(30)).toBe(30);
    expect(duracionEfectiva(30, [])).toBe(30);
    expect(duracionEfectiva(30, [15])).toBe(45);
    expect(duracionEfectiva(30, [15, 30, 10])).toBe(60);
  });

  it('disponibilidadParaEstudiante: con el cierre efectivo, el general ya cerrado no la cierra para quien tiene una concesión', () => {
    const despuesDelCierre = t('2026-12-11T16:00:00Z');
    expect(disponibilidadEvaluacion(publicada, despuesDelCierre)).toBe('cerrada');
    expect(disponibilidadParaEstudiante(publicada, [], despuesDelCierre)).toBe('cerrada');
    expect(disponibilidadParaEstudiante(publicada, [nuevo], despuesDelCierre)).toBe('abierta');
    expect(disponibilidadParaEstudiante(publicada, [nuevo], t('2026-12-12T15:00:00Z'))).toBe('cerrada');
    expect(disponibilidadParaEstudiante(publicada, [nuevo], t('2026-12-11T12:00:00Z'))).toBe('programada');
    expect(disponibilidadParaEstudiante({ ...publicada, estado: 'borrador' }, [nuevo], despuesDelCierre)).toBe('borrador');
  });

  it('limiteDelIntento con la duración y el cierre efectivos; origen del cierre automático con el cierre efectivo', () => {
    const inicio = t('2026-12-11T14:50:00Z');
    // Sin concesión: el cierre general corta el intento (10 min de 30).
    const sin = limiteDelIntento(inicio, duracionEfectiva(30), cierreEfectivo(publicada));
    expect(sin).toEqual(cierre);
    expect(origenDeCierreAutomatico(sin, cierreEfectivo(publicada))).toBe('cierre_general');
    // Con la fecha concedida, el intento dura sus 30 minutos y se cierra por tiempo.
    const con = limiteDelIntento(inicio, duracionEfectiva(30), cierreEfectivo(publicada, [nuevo]));
    expect(con).toEqual(t('2026-12-11T15:20:00Z'));
    expect(origenDeCierreAutomatico(con, cierreEfectivo(publicada, [nuevo]))).toBe('tiempo');
    // Con tiempo extra de 15 minutos y cierre general más lejos: 45 minutos.
    expect(limiteDelIntento(inicio, duracionEfectiva(30, [15]), cierreEfectivo(publicada, [nuevo]))).toEqual(t('2026-12-11T15:35:00Z'));
    // El límite coincide con el cierre efectivo: cierre general.
    expect(origenDeCierreAutomatico(nuevo, nuevo)).toBe('cierre_general');
  });

  it('limiteAmpliado (D-247): solo al alza y solo si el intento no venció', () => {
    const inicio = t('2026-12-11T14:50:00Z');
    const actual = cierre; // el cierre general cortaba el intento a las 15:00
    const ahora = t('2026-12-11T14:55:00Z');
    expect(limiteAmpliado(actual, inicio, 30, nuevo, ahora)).toEqual(t('2026-12-11T15:20:00Z'));
    expect(limiteAmpliado(actual, inicio, 45, nuevo, ahora)).toEqual(t('2026-12-11T15:35:00Z'));
    // Sin cambio o a la baja: nulo.
    expect(limiteAmpliado(t('2026-12-11T15:20:00Z'), inicio, 30, nuevo, ahora)).toBeNull();
    expect(limiteAmpliado(t('2026-12-11T15:40:00Z'), inicio, 30, nuevo, ahora)).toBeNull();
    // Vencido (sin margen, D-192): no se amplía.
    expect(limiteAmpliado(actual, inicio, 30, nuevo, cierre)).toBeNull();
    expect(limiteAmpliado(actual, inicio, 30, nuevo, t('2026-12-11T15:01:00Z'))).toBeNull();
  });

  it('bloqueoDePublicacion con plazos (D-254): pendientes y cierres efectivos futuros, tras «cerrada» y antes de los intentos', () => {
    const listo = { estado: 'publicada' as const, publicadasEn: null, disponibilidad: 'cerrada' as const, enCurso: 0, sinCalificar: 0, calificaciones: 3 };
    expect(bloqueoDePublicacion(listo)).toBeNull();
    expect(bloqueoDePublicacion({ ...listo, solicitudesPendientes: 0, cierresEfectivosFuturos: 0 })).toBeNull();
    expect(bloqueoDePublicacion({ ...listo, solicitudesPendientes: 1 })).toBe('solicitudes-plazo-pendientes');
    expect(bloqueoDePublicacion({ ...listo, cierresEfectivosFuturos: 2 })).toBe('plazos-individuales-abiertos');
    expect(bloqueoDePublicacion({ ...listo, solicitudesPendientes: 1, cierresEfectivosFuturos: 1 })).toBe('solicitudes-plazo-pendientes');
    expect(bloqueoDePublicacion({ ...listo, cierresEfectivosFuturos: 1, enCurso: 1 })).toBe('plazos-individuales-abiertos');
    // Antes de eso mandan los bloqueos anteriores.
    expect(bloqueoDePublicacion({ ...listo, disponibilidad: 'abierta', solicitudesPendientes: 1 })).toBe('evaluacion-no-cerrada');
    expect(bloqueoDePublicacion({ ...listo, publicadasEn: new Date(), solicitudesPendientes: 1 })).toBe('ya-publicadas');
    expect(bloqueoDePublicacion({ ...listo, estado: 'borrador', solicitudesPendientes: 1 })).toBe('no-publicada');
  });

  it('cierresFuturos cuenta los cierres posteriores al instante (el instante exacto ya no es futuro)', () => {
    const ahora = t('2026-12-12T15:00:00Z');
    expect(cierresFuturos([], ahora)).toBe(0);
    expect(cierresFuturos([ahora, t('2026-12-12T14:59:59Z')], ahora)).toBe(0);
    expect(cierresFuturos([t('2026-12-12T15:00:01Z'), t('2026-12-13T00:00:00Z'), ahora], ahora)).toBe(2);
  });
});
