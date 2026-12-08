/** Tipos de identificación admitidos (D-383: las reglas y sus mensajes viven aquí, en un solo lugar). */
export type TipoIdentificacion = 'cedula' | 'pasaporte';

/** Normaliza y valida la identificación. Cédula: 10 dígitos. Pasaporte: 5 a 20 letras o números. */
export function normalizarIdentificacion(tipo: TipoIdentificacion, numero: string): string | null {
  const limpio = numero.replace(/[\s-]/g, '').toUpperCase();
  if (tipo === 'cedula') return /^\d{10}$/.test(limpio) ? limpio : null;
  return /^[A-Z0-9]{5,20}$/.test(limpio) ? limpio : null;
}

export const MENSAJE_CEDULA_INVALIDA = 'La cédula debe tener 10 dígitos.';
export const MENSAJE_PASAPORTE_INVALIDO = 'El pasaporte debe tener entre 5 y 20 letras o números.';

/** Mensaje de error para una identificación que `normalizarIdentificacion` rechazó. */
export function mensajeIdentificacionInvalida(tipo: TipoIdentificacion): string {
  return tipo === 'cedula' ? MENSAJE_CEDULA_INVALIDA : MENSAJE_PASAPORTE_INVALIDO;
}
