/** Valor que sustituye a lo que no debe quedar en la auditoría (D-336). */
export const OMITIDO = '[omitido]';

/**
 * Claves sensibles: contraseñas, hashes, tokens, secretos, la clave interna de almacenamiento y cookies.
 * Se compara sin distinguir mayúsculas ni tildes. Los correos y nombres se conservan (identifican al
 * responsable o al afectado, §16.3).
 */
const CLAVE_SENSIBLE = /(contrasena|password|hash|token|secreto|secret|clavealmacenamiento|cookie)/;

function normalizar(clave: string): string {
  return clave
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_\-\s]/g, '')
    .toLowerCase();
}

/** Copia del valor con las claves sensibles sustituidas por «[omitido]». No recorta ni altera lo demás. */
export function sanear<T>(valor: T): T {
  return sanearValor(valor, new WeakSet()) as T;
}

function sanearValor(valor: unknown, vistos: WeakSet<object>): unknown {
  if (valor === null || typeof valor !== 'object') return valor;
  if (!Array.isArray(valor)) {
    // Solo se recorren objetos planos: fechas y valores especiales de Prisma (DbNull, Decimal…) quedan intactos.
    const proto = Object.getPrototypeOf(valor) as unknown;
    if (proto !== Object.prototype && proto !== null) return valor;
  }
  if (vistos.has(valor)) return valor;
  vistos.add(valor);
  if (Array.isArray(valor)) return valor.map((x) => sanearValor(x, vistos));
  const salida: Record<string, unknown> = {};
  for (const [clave, v] of Object.entries(valor)) {
    salida[clave] = CLAVE_SENSIBLE.test(normalizar(clave)) ? OMITIDO : sanearValor(v, vistos);
  }
  return salida;
}
