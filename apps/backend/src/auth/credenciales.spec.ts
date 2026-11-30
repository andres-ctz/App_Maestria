import {
  cumplePoliticaContrasena,
  generarTokenSesion,
  hashContrasena,
  hashToken,
  normalizarCorreo,
  verificarContrasena,
} from './credenciales.js';

describe('credenciales', () => {
  it.each([
    ['Maestria2026', true],
    ['Ñandú2026x', true],
    ['corta1A', false],
    ['sinnumerosAA', false],
    ['SINMINUSCULAS1', false],
    ['sinmayusculas1', false],
  ])('política de contraseñas: %s → %s', (contrasena, esperado) => {
    expect(cumplePoliticaContrasena(contrasena)).toBe(esperado);
  });

  it('genera hashes Argon2id que verifican solo la contraseña correcta', async () => {
    const hash = await hashContrasena('Maestria2026');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    await expect(verificarContrasena(hash, 'Maestria2026')).resolves.toBe(true);
    await expect(verificarContrasena(hash, 'maestria2026')).resolves.toBe(false);
  });

  it('rechaza un hash corrupto sin lanzar error', async () => {
    await expect(verificarContrasena('no-es-un-hash', 'Maestria2026')).resolves.toBe(false);
  });

  it('genera tokens distintos y guarda solo su hash', () => {
    const a = generarTokenSesion();
    const b = generarTokenSesion();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).not.toContain(a);
  });

  it('normaliza el correo', () => {
    expect(normalizarCorreo('  RSalazar@Posgrado.Example ')).toBe('rsalazar@posgrado.example');
  });
});
