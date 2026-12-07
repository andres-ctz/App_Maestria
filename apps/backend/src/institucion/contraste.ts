/** Contraste WCAG de un color frente al texto blanco de los botones (D-386). */

export const CONTRASTE_MINIMO = 4.5;

const canal = (c: number): number => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/** Luminancia relativa de un `#rrggbb` (WCAG 2.x). */
export function luminanciaRelativa(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}

/** Razón de contraste entre el blanco y el color (1 a 21). */
export function contrasteContraBlanco(hex: string): number {
  return 1.05 / (luminanciaRelativa(hex) + 0.05);
}

export const contrasteSuficiente = (hex: string): boolean => contrasteContraBlanco(hex) >= CONTRASTE_MINIMO;
