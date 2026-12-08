import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AnularRegistroDto, FiltroSeguimientoGestionDto } from './dto.js';

describe('DTO del seguimiento', () => {
  const errores = async <T extends object>(clase: new () => T, datos: object) => (await validate(plainToInstance(clase, datos))).map((e) => e.property);

  it('el reemplazo de una anulación debe ser un objeto: un arreglo o un texto es 400, no 500 (M1)', async () => {
    expect(await errores(AnularRegistroDto, { motivo: 'Error de captura', reemplazo: [] })).toContain('reemplazo');
    expect(await errores(AnularRegistroDto, { motivo: 'Error de captura', reemplazo: 'texto' })).toContain('reemplazo');
    expect(await errores(AnularRegistroDto, { motivo: 'Error de captura' })).toEqual([]);
  });

  it('la paginación de gestión admite enteros de 1 a 200 de tamaño', async () => {
    expect(await errores(FiltroSeguimientoGestionDto, { pagina: '2', tamano: '200' })).toEqual([]);
    expect(await errores(FiltroSeguimientoGestionDto, { pagina: '0' })).toContain('pagina');
    expect(await errores(FiltroSeguimientoGestionDto, { tamano: '201' })).toContain('tamano');
    expect(await errores(FiltroSeguimientoGestionDto, { tamano: 'x' })).toContain('tamano');
  });
});
