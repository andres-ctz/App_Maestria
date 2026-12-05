import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { NOTA_MINIMA_APROBACION, notaMinimaPara } from '../comun/calificacion.js';
import { PlantillaCalificacionDto } from './dto.js';
import { comprobarAsignacion, nombresRepetidos, planCompleto, puntosValidos, resumirCategoria, sumaEs100, sumarPuntos } from './reglas.js';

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
