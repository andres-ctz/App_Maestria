import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ActualizarPerfilDto, ContactoEmergenciaDto } from './mi-cuenta.dto.js';

async function errores<T extends object>(clase: new () => T, datos: object): Promise<string[]> {
  const r = await validate(plainToInstance(clase, datos), { whitelist: true, forbidNonWhitelisted: true });
  return r.map((e) => e.property).sort();
}

describe('DTO de «Mi perfil» (D-425)', () => {
  it('acepta el perfil válido, con fecha y dirección nulas', async () => {
    expect(await errores(ActualizarPerfilDto, { telefono: '+593 99 000 0001', fechaNacimiento: '1990-05-17', direccion: 'Av. Principal' })).toEqual([]);
    expect(await errores(ActualizarPerfilDto, { telefono: '+593990000001', fechaNacimiento: null, direccion: null })).toEqual([]);
  });

  it('rechaza teléfono inválido, fecha mal formada, dirección larga y campos extra', async () => {
    expect(await errores(ActualizarPerfilDto, { telefono: 'abc', fechaNacimiento: null, direccion: null })).toEqual(['telefono']);
    expect(await errores(ActualizarPerfilDto, { telefono: '+593990000001', fechaNacimiento: '17/05/1990', direccion: null })).toEqual(['fechaNacimiento']);
    expect(await errores(ActualizarPerfilDto, { telefono: '+593990000001', fechaNacimiento: null, direccion: 'x'.repeat(301) })).toEqual(['direccion']);
    expect(await errores(ActualizarPerfilDto, { telefono: '+593990000001', fechaNacimiento: null, direccion: null, correo: 'otro@x.example' })).toEqual(['correo']);
    expect(await errores(ActualizarPerfilDto, { fechaNacimiento: null, direccion: null })).toEqual(['telefono']);
  });

  it('el contacto exige nombre y teléfono; parentesco y correo son opcionales', async () => {
    expect(await errores(ContactoEmergenciaDto, { nombre: 'Rosa Pérez', telefono: '+593990000002' })).toEqual([]);
    expect(await errores(ContactoEmergenciaDto, { nombre: 'Rosa Pérez', parentesco: null, telefono: '+593990000002', correo: null })).toEqual([]);
    expect(await errores(ContactoEmergenciaDto, { nombre: 'Rosa', telefono: '+593990000002', correo: 'rosa@familia.example' })).toEqual([]);
    expect(await errores(ContactoEmergenciaDto, { nombre: '', telefono: '12' })).toEqual(['nombre', 'telefono']);
    expect(await errores(ContactoEmergenciaDto, { nombre: 'Rosa', telefono: '+593990000002', correo: 'no-es-correo' })).toEqual(['correo']);
    expect(await errores(ContactoEmergenciaDto, { nombre: 'Rosa', telefono: '+593990000002', usuarioId: 'x' })).toEqual(['usuarioId']);
  });
});
