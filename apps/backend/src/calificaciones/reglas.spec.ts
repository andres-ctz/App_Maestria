import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { NOTA_MINIMA_APROBACION, notaMinimaPara } from '../comun/calificacion.js';
import { PlantillaCalificacionDto } from './dto.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  aporteDe,
  comprobarAsignacion,
  esAprobada,
  nombresRepetidos,
  notaDeActividad,
  notaDeAsignatura,
  notaDeEvaluacion,
  planCompleto,
  promedioFinalCurso,
  precondicionesDeCierre,
  puntosValidos,
  redondearNota,
  resumirCategoria,
  SIN_REDISTRIBUCION,
  sumaEs100,
  sumarPuntos,
} from './reglas.js';

describe('suma de puntos de una plantilla (§12.1)', () => {
  it('suma con decimales exactos', () => {
    expect(sumarPuntos([6.67, 6.67, 6.66]).toFixed(2)).toBe('20.00');
    expect(sumarPuntos(['0.1', '0.2']).toFixed(2)).toBe('0.30');
  });

  it('acepta exactamente 100', () => {
    expect(sumaEs100([33.33, 33.33, 33.34])).toBe(true);
    expect(sumaEs100([50, 30, 20])).toBe(true);
  });

  it('rechaza 99,99 y 100,01', () => {
    expect(sumaEs100([33.33, 33.33, 33.33])).toBe(false);
    expect(sumaEs100([50, 30, 20.01])).toBe(false);
  });

  it('detecta nombres repetidos sin distinguir mayúsculas ni espacios', () => {
    expect(nombresRepetidos(['Tareas', ' tareas ', 'Examen'])).toEqual(['tareas']);
    expect(nombresRepetidos(['Tareas', 'Examen'])).toEqual([]);
  });
});

describe('nota mínima (P3)', () => {
  it('devuelve la constante institucional', () => {
    expect(notaMinimaPara('cualquiera')).toBe(NOTA_MINIMA_APROBACION);
    expect(notaMinimaPara('cualquiera')).toBe(70);
  });
});

describe('validación de PlantillaCalificacionDto', () => {
  const errores = async (cuerpo: unknown) => (await validate(plainToInstance(PlantillaCalificacionDto, cuerpo))).length;

  it('acepta una plantilla válida', async () => {
    expect(await errores({ nombre: 'Estándar', categorias: [{ nombre: 'Tareas', puntos: 40.5 }] })).toBe(0);
  });

  it.each([
    ['nombre vacío', { nombre: '', categorias: [{ nombre: 'A', puntos: 10 }] }],
    ['nombre de más de 100 caracteres', { nombre: 'x'.repeat(101), categorias: [{ nombre: 'A', puntos: 10 }] }],
    ['sin categorías', { nombre: 'P', categorias: [] }],
    ['puntos en 0', { nombre: 'P', categorias: [{ nombre: 'A', puntos: 0 }] }],
    ['puntos negativos', { nombre: 'P', categorias: [{ nombre: 'A', puntos: -5 }] }],
    ['puntos sobre 100', { nombre: 'P', categorias: [{ nombre: 'A', puntos: 100.01 }] }],
    ['tres decimales', { nombre: 'P', categorias: [{ nombre: 'A', puntos: 10.123 }] }],
    ['categoría sin nombre', { nombre: 'P', categorias: [{ nombre: '', puntos: 10 }] }],
  ])('rechaza %s', async (_caso, cuerpo) => {
    expect(await errores(cuerpo)).toBeGreaterThan(0);
  });
});

describe('puntos por categoría del plan (§12.2, D-265, P1)', () => {
  const v = (puntos: string, invalidada = false) => ({ puntos, invalidada });

  it('reparte 20 puntos en 6,67 + 6,67 + 6,66 sin errores de decimales', () => {
    const r = resumirCategoria(20, [v('6.67'), v('6.67'), v('6.66')]);
    expect(r.usados.toFixed(2)).toBe('20.00');
    expect(r.disponibles.toFixed(2)).toBe('0.00');
  });

  it('categoría agotada: no cabe nada más', () => {
    const r = resumirCategoria(20, [v('20')]);
    expect(comprobarAsignacion(r.disponibles, '0.01')?.error).toBe('categoria-agotada');
  });

  it('excede: queda algo pero menos de lo pedido, con la cifra disponible', () => {
    const r = resumirCategoria(20, [v('15.50')]);
    const e = comprobarAsignacion(r.disponibles, '4.51');
    expect(e?.error).toBe('excede-categoria');
    expect(e?.disponibles.toFixed(2)).toBe('4.50');
    expect(comprobarAsignacion(r.disponibles, '4.50')).toBeNull();
  });

  it('una evaluación invalidada libera sus puntos: no cuentan como usados y quedan disponibles', () => {
    const r = resumirCategoria(20, [v('10'), v('10', true)]);
    expect(r.usados.toFixed(2)).toBe('10.00');
    expect(r.liberados.toFixed(2)).toBe('10.00');
    expect(r.disponibles.toFixed(2)).toBe('10.00');
    expect(r.liberadosPendientes.toFixed(2)).toBe('10.00');
  });

  it('reasignar lo liberado deja la categoría completa y sin liberados pendientes', () => {
    const r = resumirCategoria(20, [v('10'), v('10', true), v('10')]);
    expect(r.disponibles.toFixed(2)).toBe('0.00');
    expect(r.liberadosPendientes.toFixed(2)).toBe('0.00');
    expect(planCompleto([r])).toBe(true);
  });

  it('plan completo solo si toda categoría usa todos sus puntos', () => {
    const a = resumirCategoria(40, [v('40')]);
    const b = resumirCategoria(60, [v('59.99')]);
    const c = resumirCategoria(60, [v('60')]);
    expect(planCompleto([a, c])).toBe(true);
    expect(planCompleto([a, b])).toBe(false);
    expect(planCompleto([])).toBe(false);
  });

  it('plan con puntos liberados sin reasignar no está completo', () => {
    expect(planCompleto([resumirCategoria(40, [v('40', true)])])).toBe(false);
  });

  it('puntos válidos: mayores que 0, hasta 100 y con dos decimales', () => {
    expect(puntosValidos('0.01')).toBe(true);
    expect(puntosValidos('100')).toBe(true);
    expect(puntosValidos('0')).toBe(false);
    expect(puntosValidos('-1')).toBe(false);
    expect(puntosValidos('100.01')).toBe(false);
    expect(puntosValidos('1.234')).toBe(false);
  });
});

describe('cálculo provisional de la nota de la asignatura (§12.9, D-271)', () => {
  const D = (v: string | number) => new Prisma.Decimal(v);

  it('el aporte es nota × puntos / 100 y la suma es exacta con decimales', () => {
    expect(aporteDe(D('83.33'), D('6.67')).toFixed(6)).toBe('5.558111');
    const aportes = [aporteDe(D(100), D('6.67')), aporteDe(D(100), D('6.67')), aporteDe(D(100), D('6.66'))];
    expect(sumarPuntos(aportes).toFixed(2)).toBe('20.00');
  });

  it('suma los aportes y redondea a 2 decimales con la mitad hacia arriba', () => {
    // 70.05 × 50 / 100 + 70.00 × 50 / 100 = 70.025 → 70.03
    const r = notaDeAsignatura({ planCompleto: true, aportes: [aporteDe(D('70.05'), 50), aporteDe(D('70.00'), 50)] });
    expect(r.nota!.toFixed(2)).toBe('70.03');
    expect(redondearNota(D('84.395')).toFixed(2)).toBe('84.40');
    expect(redondearNota(D('84.394999')).toFixed(2)).toBe('84.39');
  });

  it('69,99 no aprueba y 70,00 sí (la nota mínima sale de notaMinimaPara)', () => {
    expect(esAprobada(D('69.99'), notaMinimaPara('a'))).toBe(false);
    expect(esAprobada(D('70.00'), notaMinimaPara('a'))).toBe(true);
  });

  it('con el plan incompleto la nota es nula con su motivo', () => {
    expect(notaDeAsignatura({ planCompleto: false, aportes: [D(50), D(50)] })).toEqual({ nota: null, motivo: 'plan-incompleto' });
  });

  it('un elemento pendiente no cuenta como 0: la nota es nula', () => {
    expect(notaDeAsignatura({ planCompleto: true, aportes: [D(60), null] })).toEqual({ nota: null, motivo: 'pendientes' });
  });

  it('«No rendida» vale 0; si no, la nota del intento que cuenta', () => {
    expect(notaDeEvaluacion({ noRendida: true, nota: D('55') }).toFixed(2)).toBe('0.00');
    expect(notaDeEvaluacion({ noRendida: false, nota: '88.50' }).toFixed(2)).toBe('88.50');
  });

  it('en una actividad cuenta el ajuste individual si lo hay (D-167)', () => {
    expect(notaDeActividad('80.00', '90.50').toFixed(2)).toBe('90.50');
    expect(notaDeActividad('80.00', null).toFixed(2)).toBe('80.00');
  });

  it('sin redistribución (P1) los puntos liberados siguen sin reasignar', () => {
    expect(SIN_REDISTRIBUCION.puntosSinReasignar(D('10')).toFixed(2)).toBe('10.00');
  });
});

describe('precondiciones de cierre (§12.4)', () => {
  const limpio = { cursoAdmite: true, etiquetaCurso: 'En curso', planCompleto: true, liberadosPendientes: new Prisma.Decimal(0), sinPublicar: [], porRevisar: [], plazosPendientes: [] };
  const el = { tipo: 'actividad' as const, id: 'a', titulo: 'Tarea' };

  it('sin motivos se puede cerrar', () => {
    expect(precondicionesDeCierre(limpio)).toEqual({ puedeCerrar: true, motivos: [] });
  });

  it('informa cada motivo con su código, en orden', () => {
    const r = precondicionesDeCierre({
      cursoAdmite: false,
      etiquetaCurso: 'Suspendido',
      planCompleto: false,
      liberadosPendientes: new Prisma.Decimal(10),
      sinPublicar: [el],
      porRevisar: [{ elemento: el, cantidad: 2 }],
      plazosPendientes: [{ elemento: el, cantidad: 1 }],
    });
    expect(r.puedeCerrar).toBe(false);
    expect(r.motivos.map((m) => m.codigo)).toEqual(['curso-no-admite', 'plan-incompleto', 'puntos-liberados', 'elementos-sin-publicar', 'por-revisar', 'plazos-pendientes']);
    expect(r.motivos.find((m) => m.codigo === 'por-revisar')!.cantidad).toBe(2);
  });
});

describe('promedio final del curso (D-387, D-418)', () => {
  const r = (nota: string, aprobado: boolean) => ({ notaFinal: nota, aprobado });

  it('promedia las notas finales con dos decimales, mitad hacia arriba', () => {
    // (70 + 70,01) / 2 = 70,005 → 70,01
    const x = promedioFinalCurso([r('70.00', true), r('70.01', true)]);
    expect(x.promedio!.toFixed(2)).toBe('70.01');
    expect(promedioFinalCurso([r('80', true), r('90.5', true), r('85', true)]).promedio!.toFixed(2)).toBe('85.17');
  });

  it('aprobado cuando todas las asignaturas están aprobadas', () => {
    expect(promedioFinalCurso([r('70', true), r('95', true)])).toMatchObject({ aprobado: true, motivo: null, publicadas: 2, total: 2 });
  });

  it('con una asignatura reprobada el curso no se aprueba aunque el promedio pase de 70 (opción B)', () => {
    const x = promedioFinalCurso([r('100', true), r('65', false)]);
    expect(x.promedio!.toFixed(2)).toBe('82.50');
    expect(x.aprobado).toBe(false);
  });

  it('con una asignatura sin publicar no hay promedio y se informa n de m', () => {
    expect(promedioFinalCurso([r('90', true), null, r('80', true)])).toEqual({ promedio: null, aprobado: null, motivo: 'asignaturas-sin-publicar', publicadas: 2, total: 3 });
  });

  it('sin asignaturas no hay promedio', () => {
    expect(promedioFinalCurso([])).toEqual({ promedio: null, aprobado: null, motivo: 'sin-asignaturas', publicadas: 0, total: 0 });
  });
});
