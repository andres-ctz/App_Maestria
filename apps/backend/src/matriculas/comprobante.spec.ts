import { codigoValido, formatearCodigo, formatoFecha, generarComprobante, normalizarCodigo, nuevoCodigo } from './comprobante.js';

describe('código del comprobante (D-066)', () => {
  it('tiene 16 caracteres Crockford en mayúsculas, sin I, L, O ni U (80 bits)', () => {
    for (let i = 0; i < 200; i += 1) {
      const c = nuevoCodigo();
      expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{16}$/);
      expect(c).not.toMatch(/[ILOU]/);
    }
  });

  it('no se repite y reparte los 32 símbolos (aleatorio, no secuencial)', () => {
    const codigos = new Set<string>();
    const simbolos = new Set<string>();
    for (let i = 0; i < 500; i += 1) {
      const c = nuevoCodigo();
      codigos.add(c);
      for (const ch of c) simbolos.add(ch);
    }
    expect(codigos.size).toBe(500);
    expect(simbolos.size).toBe(32);
  });

  it('se muestra en grupos de 4 con guiones y se normaliza de vuelta', () => {
    const c = nuevoCodigo();
    const formateado = formatearCodigo(c);
    expect(formateado).toMatch(/^([0-9A-Z]{4}-){3}[0-9A-Z]{4}$/);
    expect(normalizarCodigo(formateado)).toBe(c);
    expect(normalizarCodigo(` ${formateado.toLowerCase()} `)).toBe(c);
  });

  it('la normalización aplica O→0, I y L→1 y la validación rechaza lo que no tiene el formato', () => {
    expect(normalizarCodigo('o0il-1L')).toBe('001111');
    expect(codigoValido('0123456789ABCDEF')).toBe(true);
    expect(codigoValido('0123456789ABCDE')).toBe(false);
    expect(codigoValido('0123456789ABCDEU')).toBe(false);
    expect(codigoValido("0123456789ABCD'-")).toBe(false);
    expect(codigoValido('')).toBe(false);
  });
});

describe('comprobante en PDF (D-022)', () => {
  it('genera un PDF válido: empieza por %PDF- y termina en %%EOF', async () => {
    const pdf = await generarComprobante({
      codigo: nuevoCodigo(),
      estudiante: { nombres: 'Valeria', apellidos: 'Gutiérrez Ramos', identificacion: '9900000009' },
      programa: 'Maestría en Gestión Pública',
      convocatoria: 'Curso preparatorio de Gestión Pública 2026-II',
      matriculadaEn: new Date('2026-12-02T03:30:00Z'),
      urlVerificacion: 'http://localhost:3000/verificar/ABCD-EFGH-JKMN-PQRS',
      zona: 'America/Guayaquil',
    });
    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.subarray(-8).toString('latin1').trim().endsWith('%%EOF')).toBe(true);
  });

  it('las fechas van en DD/MM/AAAA, hora de Ecuador', () => {
    // 02:30 UTC del 02/12 son las 21:30 del 01/12 en Guayaquil.
    expect(formatoFecha(new Date('2026-12-02T02:30:00Z'), 'America/Guayaquil')).toBe('01/12/2026');
  });
});
