import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ActualizarColoresDto, ActualizarDatosDto } from './dto.js';

const base = { version: 3, nombre: 'Universidad de Prueba', unidad: 'Escuela de Posgrado', correo: 'contacto@posgrado.example', telefono: '+593 2 000 0000', sitioWeb: 'https://posgrado.example' };

async function campos(cambio: Record<string, unknown>): Promise<string[]> {
  const dto = plainToInstance(ActualizarDatosDto, { ...base, ...cambio });
  return (await validate(dto, { whitelist: true, forbidNonWhitelisted: true })).map((e) => e.property);
}

describe('datos institucionales: validación (D-362)', () => {
  it('acepta datos válidos y vacíos opcionales (se guardan como nulos, con el texto recortado)', async () => {
    expect(await campos({})).toEqual([]);
    const dto = plainToInstance(ActualizarDatosDto, { version: 1, nombre: '  Universidad  ', unidad: '   ', correo: '', telefono: '', direccion: '', sitioWeb: '', textoDocumentos: ' Pie ' });
    expect(await validate(dto)).toEqual([]);
    expect(dto).toMatchObject({ nombre: 'Universidad', unidad: null, correo: null, telefono: null, direccion: null, sitioWeb: null, textoDocumentos: 'Pie' });
  });

  it('el esquema HTTPS en mayúsculas se normaliza a minúsculas antes de validar', async () => {
    const dto = plainToInstance(ActualizarDatosDto, { ...base, sitioWeb: ' HTTPS://posgrado.example ' });
    expect(await validate(dto)).toEqual([]);
    expect(dto.sitioWeb).toBe('https://posgrado.example');
  });

  it('nombre: obligatorio, 2 a 150 caracteres', async () => {
    expect(await campos({ nombre: '' })).toEqual(['nombre']);
    expect(await campos({ nombre: ' a ' })).toEqual(['nombre']);
    expect(await campos({ nombre: undefined })).toEqual(['nombre']);
    expect(await campos({ nombre: 'x'.repeat(151) })).toEqual(['nombre']);
    expect(await campos({ nombre: 'x'.repeat(150) })).toEqual([]);
  });

  it('longitudes máximas de unidad (150), dirección (300) y texto para documentos (300)', async () => {
    expect(await campos({ unidad: 'x'.repeat(151) })).toEqual(['unidad']);
    expect(await campos({ direccion: 'x'.repeat(301) })).toEqual(['direccion']);
    expect(await campos({ textoDocumentos: 'x'.repeat(301) })).toEqual(['textoDocumentos']);
    expect(await campos({ direccion: 'x'.repeat(300), textoDocumentos: 'x'.repeat(300) })).toEqual([]);
  });

  it('correo y teléfono con formato', async () => {
    expect(await campos({ correo: 'no-es-correo' })).toEqual(['correo']);
    expect(await campos({ correo: `${'a'.repeat(250)}@x.example` })).toEqual(['correo']);
    expect(await campos({ telefono: 'abc123456' })).toEqual(['telefono']);
    expect(await campos({ telefono: '12345' })).toEqual(['telefono']);
    expect(await campos({ telefono: '1'.repeat(21) })).toEqual(['telefono']);
    expect(await campos({ telefono: '(02) 255-0000' })).toEqual([]);
  });

  it('sitio web: solo https, sin credenciales ni esquemas peligrosos', async () => {
    for (const sitio of ['http://posgrado.example', 'javascript:alert(1)', 'ftp://posgrado.example', 'https://usuario:clave@posgrado.example', 'posgrado.example', 'https://', 'data:text/html,hola']) {
      expect([sitio, await campos({ sitioWeb: sitio })]).toEqual([sitio, ['sitioWeb']]);
    }
    expect(await campos({ sitioWeb: 'https://www.posgrado.example/contacto' })).toEqual([]);
  });

  it('la versión es obligatoria y entera; los campos desconocidos (colores incluidos) se rechazan', async () => {
    expect(await campos({ version: undefined })).toEqual(['version']);
    expect(await campos({ version: 'x' })).toEqual(['version']);
    expect(await campos({ version: 0 })).toEqual(['version']);
    expect(await campos({ colorPrincipal: '#ffffff' })).toEqual(['colorPrincipal']);
    expect(await campos({ id: 'otra' })).toEqual(['id']);
  });
});

describe('colores institucionales: validación (D-386)', () => {
  const colores = (c: Record<string, unknown>) => plainToInstance(ActualizarColoresDto, { version: 2, ...c });

  it('acepta #rrggbb, lo guarda en minúsculas y trata vacío u omitido como nulo/ausente', async () => {
    const dto = colores({ colorPrincipal: ' #0A3D62 ', colorAcento: '' });
    expect(await validate(dto)).toEqual([]);
    expect(dto.colorPrincipal).toBe('#0a3d62');
    expect(dto.colorAcento).toBeNull();
    expect(await validate(colores({}))).toEqual([]);
  });

  it('rechaza formatos que no son #rrggbb (también intentos de inyección)', async () => {
    for (const malo of ['0a3d62', '#fff', '#12345g', '#0a3d6200', 'red', '#000000;}body{display:none', 'oklch(0.5 0.1 200)']) {
      const errores = await validate(colores({ colorPrincipal: malo }));
      expect(errores.map((e) => e.property)).toEqual(['colorPrincipal']);
    }
    expect((await validate(colores({ colorAcento: 'azul' }))).map((e) => e.property)).toEqual(['colorAcento']);
  });
});
