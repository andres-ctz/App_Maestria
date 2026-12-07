/**
 * Zona horaria, región y etiqueta de la hora que usa la interfaz (D-379, D-380, D-381).
 *
 * Se fijan al compilar (`pnpm build` o `pnpm dev`) y deben coincidir con `TIME_ZONE` y
 * `ETIQUETA_ZONA_HORARIA` del backend. Los valores por defecto son los de Ecuador.
 * Es el único archivo de la interfaz donde pueden aparecer estos literales.
 */
const sinVacios = (valor: string | undefined, porDefecto: string): string => (valor && valor.trim() ? valor.trim() : porDefecto)

/** Zona horaria IANA con la que se muestran y calculan las fechas. */
export const ZONA_HORARIA = sinVacios(process.env.NEXT_PUBLIC_ZONA_HORARIA, "America/Guayaquil")

/** Región (idioma y formato de números y fechas) para `Intl` y `toLocaleString`. */
export const LOCALE = sinVacios(process.env.NEXT_PUBLIC_LOCALE, "es-EC")

/** Cómo se nombra la hora en los textos de la interfaz: «hora de Ecuador». */
export const ETIQUETA_ZONA = sinVacios(process.env.NEXT_PUBLIC_ETIQUETA_ZONA_HORARIA, "hora de Ecuador")
