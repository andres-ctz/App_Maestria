import { CONTRASTE_MINIMO, contrasteContraBlanco, contrasteSuficiente, luminanciaRelativa } from './contraste.js';

describe('contraste de colores (D-386)', () => {
  it('luminancia: negro 0, blanco 1', () => {
    expect(luminanciaRelativa('#000000')).toBe(0);
    expect(luminanciaRelativa('#ffffff')).toBeCloseTo(1, 5);
  });

  it('contraste contra blanco: negro 21:1, blanco 1:1, #767676 ≈ 4,54:1', () => {
    expect(contrasteContraBlanco('#000000')).toBeCloseTo(21, 1);
    expect(contrasteContraBlanco('#ffffff')).toBeCloseTo(1, 5);
    expect(contrasteContraBlanco('#767676')).toBeCloseTo(4.54, 1);
  });

  it('el mínimo es 4,5: #767676 pasa, #777777 no, el amarillo no y el azul oscuro sí', () => {
    expect(CONTRASTE_MINIMO).toBe(4.5);
    expect(contrasteSuficiente('#767676')).toBe(true);
    expect(contrasteSuficiente('#777777')).toBe(false);
    expect(contrasteSuficiente('#ffff00')).toBe(false);
    expect(contrasteSuficiente('#0a3d62')).toBe(true);
  });
});
