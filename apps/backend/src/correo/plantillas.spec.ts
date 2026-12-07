import { MARCA_PREDETERMINADA } from '../comun/marca.js';
import { correoActivacion, correoCuentaExistente, correoNotificacion, correoRecuperacion, correoVerificacion } from './plantillas.js';
import { MarcaCorreoService } from './marca-correo.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const jest = import.meta.jest;
const marca = { nombre: 'Instituto Andino', unidad: 'Dirección de Posgrado' };

describe('plantillas de correo con la marca de la institución (D-382)', () => {
  it('sin marca (valor por defecto) el pie sigue siendo «Escuela de Posgrado»', () => {
    const c = correoVerificacion('Ana', 'ana@correo.example', 'http://localhost:3000/x', 24);
    expect(c.html).toContain('Escuela de Posgrado · Este es un mensaje automático');
    expect(correoActivacion('Ana', 'ana@correo.example', 'http://localhost:3000/x', 72).texto).toContain('La Escuela de Posgrado creó una cuenta para ti');
  });

  it('usa el nombre y la unidad personalizados en el pie y el texto', () => {
    for (const c of [
      correoVerificacion('Ana', 'a@correo.example', 'http://localhost:3000/x', 24, marca),
      correoCuentaExistente('Ana', 'a@correo.example', 'http://localhost:3000/login', marca),
      correoRecuperacion('Ana', 'a@correo.example', 'http://localhost:3000/x', 30, marca),
    ]) {
      expect(c.html).toContain('Dirección de Posgrado · Este es un mensaje automático');
      expect(c.html).not.toContain('Escuela de Posgrado');
    }
    expect(correoActivacion('Ana', 'a@correo.example', 'http://localhost:3000/x', 72, marca).texto).toContain('La Dirección de Posgrado creó una cuenta');
    const n = correoNotificacion('a@correo.example', 'Aviso', 'http://localhost:3000/x', marca);
    expect(n.texto).toContain('Tienes una novedad en Instituto Andino.');
    expect(n.html).toContain('Abrir en Instituto Andino');
  });

  it('sin unidad el pie usa el nombre', () => {
    const c = correoVerificacion('Ana', 'a@correo.example', 'http://localhost:3000/x', 24, { nombre: 'Instituto Andino', unidad: null });
    expect(c.html).toContain('Instituto Andino · Este es un mensaje automático');
  });

  it('escapa el HTML del nombre y la unidad', () => {
    const mala = { nombre: '<script>alert(1)</script>', unidad: 'A & "B" <img src=x>' };
    for (const c of [
      correoVerificacion('Ana', 'a@correo.example', 'http://localhost:3000/x', 24, mala),
      correoActivacion('Ana', 'a@correo.example', 'http://localhost:3000/x', 72, mala),
      correoNotificacion('a@correo.example', 'Aviso', 'http://localhost:3000/x', mala),
    ]) {
      expect(c.html).not.toContain('<script>');
      expect(c.html).not.toContain('<img');
    }
    const n = correoNotificacion('a@correo.example', 'Aviso', 'http://localhost:3000/x', mala);
    expect(n.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(correoVerificacion('Ana', 'a@correo.example', 'http://localhost:3000/x', 24, mala).html).toContain('A &amp; &quot;B&quot; &lt;img src=x&gt;');
  });
});

describe('MarcaCorreoService.marcaParaCorreos', () => {
  const con = (findUnique: jest.Mock) => new MarcaCorreoService({ configuracionInstitucional: { findUnique } } as unknown as PrismaService);

  it('devuelve el nombre y la unidad de la fila', async () => {
    expect(await con(jest.fn().mockResolvedValue({ nombre: 'Instituto Andino', unidad: 'Dirección de Posgrado' })).marcaParaCorreos()).toEqual(marca);
  });

  it('una unidad vacía pasa a null', async () => {
    expect(await con(jest.fn().mockResolvedValue({ nombre: 'Instituto Andino', unidad: '  ' })).marcaParaCorreos()).toEqual({ nombre: 'Instituto Andino', unidad: null });
  });

  it('si falla la lectura o no hay fila, devuelve el respaldo sin lanzar', async () => {
    expect(await con(jest.fn().mockRejectedValue(new Error('base caída'))).marcaParaCorreos()).toEqual(MARCA_PREDETERMINADA);
    expect(await con(jest.fn().mockResolvedValue(null)).marcaParaCorreos()).toEqual(MARCA_PREDETERMINADA);
  });
});
