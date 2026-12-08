/** Nombre del producto cuando no hay identidad institucional que leer (respaldo; D-382). */
export const NOMBRE_PRODUCTO_PREDETERMINADO = 'App Maestría';

/** Unidad de respaldo en el pie de los correos: la de la fila sembrada. */
export const UNIDAD_PREDETERMINADA = 'Escuela de Posgrado';

/** Subtítulo del comprobante de matrícula. */
export const SUBTITULO_COMPROBANTE = 'Curso preparatorio para maestría';

/** Lo que llevan los correos de la institución (D-382). */
export interface MarcaCorreo {
  nombre: string;
  unidad: string | null;
}

export const MARCA_PREDETERMINADA: MarcaCorreo = { nombre: NOMBRE_PRODUCTO_PREDETERMINADO, unidad: UNIDAD_PREDETERMINADA };
