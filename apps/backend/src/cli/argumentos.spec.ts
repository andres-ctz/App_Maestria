import { parsearArgumentos, parsearArgumentosRestablecer } from './argumentos.js';

const base = ['--correo', ' Admin@Posgrado.Example ', '--nombres', ' Ana  María ', '--apellidos', 'Pérez', '--identificacion', '99-00000099'];

describe('parsearArgumentos (crear-administrador)', () => {
  it('normaliza correo, nombres e identificación y usa cédula por defecto', () => {
    expect(parsearArgumentos(base)).toEqual({
      ok: true,
      datos: {
        correo: 'admin@posgrado.example',
        nombres: 'Ana María',
        apellidos: 'Pérez',
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: '9900000099',
        telefono: '',
        otro: false,
      },
    });
  });

  it('acepta pasaporte, teléfono y --otro', () => {
    const r = parsearArgumentos([...base.slice(0, 6), '--identificacion', 'ab12345', '--tipo', 'pasaporte', '--telefono', '+593990000099', '--otro']);
    expect(r).toMatchObject({ ok: true, datos: { tipoIdentificacion: 'pasaporte', numeroIdentificacion: 'AB12345', telefono: '+593990000099', otro: true } });
  });

  it.each([
    [['--correo', 'a@b.example'], 'Falta los nombres'],
    [[...base, '--tipo', 'dni'], 'cedula o pasaporte'],
    [[...base, '--telefono', 'abc'], 'teléfono'],
    [[...base, '--extra', 'x'], 'no reconocido'],
    [[...base, '--telefono'], 'Falta el valor'],
    [['--correo', 'sin-arroba', ...base.slice(2)], 'correo electrónico válido'],
    [[...base.slice(0, 6), '--identificacion', '123'], 'cédula debe tener 10 dígitos'],
    [[...base.slice(0, 6), '--identificacion', '12', '--tipo', 'pasaporte'], 'pasaporte'],
  ])('rechaza %j', (argv, texto) => {
    const r = parsearArgumentos(argv);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(texto);
  });
});

describe('parsearArgumentosRestablecer (restablecer-contrasena-protegida)', () => {
  it('normaliza el correo', () => {
    expect(parsearArgumentosRestablecer(['--correo', ' Admin@Posgrado.Example '])).toEqual({ ok: true, correo: 'admin@posgrado.example' });
  });

  it.each([
    [[], 'Falta el correo'],
    [['--correo'], 'Falta el correo'],
    [['--correo', 'sin-arroba'], 'correo electrónico válido'],
    [['--correo', 'a@b.example', '--contrasena', 'Abcdefg1'], 'no reconocido'],
  ])('rechaza %j', (argv, texto) => {
    const r = parsearArgumentosRestablecer(argv);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(texto);
  });
});
