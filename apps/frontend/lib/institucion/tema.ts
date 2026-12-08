/**
 * Colores institucionales (§3.3, D-368, D-386): validación, contraste y CSS generado. Sin dependencias de servidor.
 * El CSS solo se arma con valores que pasaron `esColorValido`: nunca se interpola texto sin validar (riesgo de inyección CSS).
 */

export interface ColoresInstitucion {
  principal: string | null
  acento: string | null
}

export const SIN_COLORES: ColoresInstitucion = { principal: null, acento: null }

const COLOR = /^#[0-9a-fA-F]{6}$/
export const CONTRASTE_MINIMO = 4.5

export function esColorValido(x: unknown): x is string {
  return typeof x === "string" && COLOR.test(x)
}

/** Devuelve el color en minúsculas, o `null` si no es un `#rrggbb` válido. */
export function colorONulo(x: unknown): string | null {
  return esColorValido(x) ? x.toLowerCase() : null
}

const canal = (c: number) => {
  const v = c / 255
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

/** Razón de contraste (WCAG) del color frente al texto blanco de los botones; igual que el cálculo del backend. */
export function contrasteContraBlanco(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  const l = 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255)
  return 1.05 / (l + 0.05)
}

/** Texto del aviso de contraste del formulario, o `null` si el color sirve (o no hay color). */
export function avisoContraste(hex: string): string | null {
  if (!esColorValido(hex)) return null
  const razon = contrasteContraBlanco(hex)
  if (razon >= CONTRASTE_MINIMO) return null
  return `Este color tiene un contraste de ${razon.toFixed(1).replace(".", ",")}:1 con el texto blanco de los botones; se necesita al menos 4,5:1. Elige un color más oscuro.`
}

/**
 * CSS que sobrescribe las variables del tema en `:root` y `.dark` (valores de `globals.css`, que no se modifica).
 * En claro el color principal va tal cual; en oscuro se conserva el tono con la claridad del tema por defecto (sintaxis de color relativo).
 * El texto de los botones (`--primary-foreground`) y el de acento no se tocan. Sin colores válidos devuelve cadena vacía.
 */
export function generarCssTema(colores: Partial<ColoresInstitucion> | null | undefined): string {
  const principal = colorONulo(colores?.principal)
  const acento = colorONulo(colores?.acento)
  const claro: string[] = []
  const oscuro: string[] = []
  if (principal) {
    claro.push(
      `--primary:${principal}`,
      `--chart-1:${principal}`,
      `--sidebar-primary:${principal}`,
      `--ring:oklch(from ${principal} 0.55 c h)`,
      `--sidebar-ring:oklch(from ${principal} 0.55 c h)`,
    )
    oscuro.push(
      `--primary:oklch(from ${principal} 0.72 c h)`,
      `--chart-1:oklch(from ${principal} 0.72 c h)`,
      `--sidebar-primary:oklch(from ${principal} 0.72 c h)`,
      `--ring:oklch(from ${principal} 0.65 c h)`,
      `--sidebar-ring:oklch(from ${principal} 0.65 c h)`,
    )
  }
  if (acento) {
    claro.push(`--accent:oklch(from ${acento} 0.94 min(c, 0.04) h)`, `--sidebar-accent:oklch(from ${acento} 0.93 min(c, 0.04) h)`)
    oscuro.push(`--accent:oklch(from ${acento} 0.29 min(c, 0.05) h)`, `--sidebar-accent:oklch(from ${acento} 0.27 min(c, 0.05) h)`)
  }
  if (!claro.length) return ""
  return `:root{${claro.join(";")}}.dark{${oscuro.join(";")}}`
}
