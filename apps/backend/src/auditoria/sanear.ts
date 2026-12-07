import { Prisma } from '../generated/prisma/client.js';

/** Valor que sustituye a lo que no debe quedar en la auditoría (D-336). */
export const OMITIDO = '[omitido]';

/**
 * Claves sensibles: contraseñas, hashes, tokens, secretos, la clave interna de almacenamiento y cookies.
 * Se compara sin distinguir mayúsculas ni tildes. Los correos y nombres se conservan (identifican al
 * responsable o al afectado, §16.3).
 */
const CLAVE_SENSIBLE = /(contrasena|password|hash|token|clavealmacenamiento|cookie)/;
const PALABRA_SECRETA = /^(secret|secreto)s?$/;

function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** «secret»/«secreto» como palabra de la clave (secretKey, client_secret) y no dentro de otra («secretaria»). */
function esClaveSecreta(clave: string): boolean {
  const palabras = sinTildes(clave)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/);
  if (palabras.some((p) => PALABRA_SECRETA.test(p))) return true;
  // Todo en minúsculas y pegado (clientsecret): al inicio o al final de la clave.
  const n = normalizar(clave);
  return /^secre(t|to)(?!aria)/.test(n) || /secre(t|to)$/.test(n);
}

function normalizar(clave: string): string {
  return clave
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_\-\s]/g, '')
    .toLowerCase();
}

/** Copia del valor con las claves sensibles sustituidas por «[omitido]». No recorta ni altera lo demás. */
export function sanear<T>(valor: T): T {
  return sanearValor(valor, []) as T;
}

/** Fechas y valores especiales de Prisma (Decimal, DbNull, JsonNull…) quedan intactos; el resto de objetos se recorre. */
function esValorOpaco(valor: object): boolean {
  return valor instanceof Date || Prisma.Decimal.isDecimal(valor) || valor === Prisma.DbNull || valor === Prisma.JsonNull || valor === Prisma.AnyNull;
}

/** `antecesores` es la pila del camino actual: solo un objeto que se contiene a sí mismo es un ciclo. */
function sanearValor(valor: unknown, antecesores: object[]): unknown {
  if (valor === null || typeof valor !== 'object' || esValorOpaco(valor)) return valor;
  if (antecesores.includes(valor)) return '[ciclo]';
  antecesores.push(valor);
  try {
    if (Array.isArray(valor)) return valor.map((x) => sanearValor(x, antecesores));
    const salida: Record<string, unknown> = {};
    for (const [clave, v] of Object.entries(valor)) {
      salida[clave] = CLAVE_SENSIBLE.test(normalizar(clave)) || esClaveSecreta(clave) ? OMITIDO : sanearValor(v, antecesores);
    }
    return salida;
  } finally {
    antecesores.pop();
  }
}
