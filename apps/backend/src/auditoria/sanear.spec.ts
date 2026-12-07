import { Prisma } from '../generated/prisma/client.js';
import { OMITIDO, sanear } from './sanear.js';

describe('sanear (D-336)', () => {
  it('omite contraseñas, hashes, tokens, secretos, claves de almacenamiento y cookies, en cualquier nivel', () => {
    const entrada = {
      correo: 'ana@correo.example',
      nombres: 'Ana',
      contrasena: 'x',
      contraseña: 'x',
      passwordHash: 'x',
      hashContrasena: 'x',
      token: 'x',
      tokenCuenta: 'x',
      secreto: 'x',
      claveAlmacenamiento: 'storage/2026/abc',
      cookie: 'x',
      anidado: { Contrasena_Nueva: 'x', ok: 1, lista: [{ refreshToken: 'x', id: 'a' }] },
    };
    expect(sanear(entrada)).toEqual({
      correo: 'ana@correo.example',
      nombres: 'Ana',
      contrasena: OMITIDO,
      contraseña: OMITIDO,
      passwordHash: OMITIDO,
      hashContrasena: OMITIDO,
      token: OMITIDO,
      tokenCuenta: OMITIDO,
      secreto: OMITIDO,
      claveAlmacenamiento: OMITIDO,
      cookie: OMITIDO,
      anidado: { Contrasena_Nueva: OMITIDO, ok: 1, lista: [{ refreshToken: OMITIDO, id: 'a' }] },
    });
  });

  it('no altera ni recorta lo demás ni modifica el original', () => {
    const entrada = { texto: 'a'.repeat(5000), n: 3, b: false, nulo: null, lista: [1, 'dos', { tres: 3 }] };
    const copia = JSON.parse(JSON.stringify(entrada)) as typeof entrada;
    expect(sanear(entrada)).toEqual(entrada);
    expect(entrada).toEqual(copia);
    expect(sanear({ contrasena: 'x' })).not.toBe(entrada);
  });

  it('deja intactos los valores simples y las fechas', () => {
    const f = new Date('2026-12-05T10:00:00Z');
    expect(sanear('texto')).toBe('texto');
    expect(sanear(5)).toBe(5);
    expect(sanear(null)).toBeNull();
    expect((sanear({ f }) as { f: Date }).f).toBe(f);
  });

  it('no se cuelga con referencias circulares', () => {
    const a: Record<string, unknown> = { id: 1 };
    a.yo = a;
    expect(() => sanear(a)).not.toThrow();
  });

  it('un mismo objeto repetido en dos ramas se sanea en ambas; solo los ciclos se cortan', () => {
    const comun = { token: 'x', ok: 1 };
    expect(sanear({ a: comun, b: [comun] })).toEqual({ a: { token: OMITIDO, ok: 1 }, b: [{ token: OMITIDO, ok: 1 }] });
    const a: Record<string, unknown> = { id: 1, token: 'x' };
    a.yo = a;
    expect(sanear(a)).toEqual({ id: 1, token: OMITIDO, yo: '[ciclo]' });
  });

  it('recorre instancias de clase pero no fechas ni valores de Prisma', () => {
    class Dato {
      token = 'x';
      id = 2;
    }
    const decimal = new Prisma.Decimal('1.5');
    const salida = sanear({ d: new Dato(), decimal, vacio: Prisma.DbNull, json: Prisma.JsonNull }) as Record<string, unknown>;
    expect(salida.d).toEqual({ token: OMITIDO, id: 2 });
    expect(salida.decimal).toBe(decimal);
    expect(salida.vacio).toBe(Prisma.DbNull);
    expect(salida.json).toBe(Prisma.JsonNull);
  });

  it('«secret» solo como palabra o prefijo, no «secretaria»', () => {
    const r = sanear({ secret: 1, secretKey: 2, clientSecret: 3, client_secret: 4, clientsecret: 5, secretaria: 'Ana', secretariaId: 'a', secretaría: 'b' }) as Record<string, unknown>;
    expect(r).toEqual({ secret: OMITIDO, secretKey: OMITIDO, clientSecret: OMITIDO, client_secret: OMITIDO, clientsecret: OMITIDO, secretaria: 'Ana', secretariaId: 'a', secretaría: 'b' });
  });
});
