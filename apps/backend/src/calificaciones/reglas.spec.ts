import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { NOTA_MINIMA_APROBACION, notaMinimaPara } from '../comun/calificacion.js';
import { PlantillaCalificacionDto } from './dto.js';
import { nombresRepetidos, sumaEs100, sumarPuntos } from './reglas.js';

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
