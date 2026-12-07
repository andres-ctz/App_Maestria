import { mensajeIdentificacionInvalida, normalizarIdentificacion, type TipoIdentificacion } from '../comun/identificacion.js';
import { normalizarCorreo } from '../auth/credenciales.js';

export interface DatosAdministradorInicial {
  correo: string;
  nombres: string;
  apellidos: string;
  tipoIdentificacion: TipoIdentificacion;
  numeroIdentificacion: string;
  /** Vacío si no se indicó (la columna es obligatoria; el teléfono se puede completar luego). */
  telefono: string;
  /** Permite crear un administrador aunque ya exista otro activo. */
  otro: boolean;
}

export const USO_CREAR_ADMINISTRADOR =
  'Uso: pnpm crear-administrador --correo <correo> --nombres <nombres> --apellidos <apellidos> --identificacion <número> ' +
  '[--tipo cedula|pasaporte] [--telefono <teléfono>] [--otro]';

const OPCIONES_CON_VALOR = ['correo', 'nombres', 'apellidos', 'identificacion', 'tipo', 'telefono'] as const;
const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REGEX_TELEFONO = /^\+?[0-9][0-9 ()-]{6,19}$/;

export type ResultadoArgumentos = { ok: true; datos: DatosAdministradorInicial } | { ok: false; error: string };

/** Valida los argumentos con las mismas reglas que el alta de cuentas (identificación, correo, teléfono). */
export function parsearArgumentos(argv: string[]): ResultadoArgumentos {
  const valores: Record<string, string> = {};
  let otro = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--otro') {
      otro = true;
      continue;
    }
    const nombre = arg.startsWith('--') ? arg.slice(2) : '';
    if (!(OPCIONES_CON_VALOR as readonly string[]).includes(nombre)) return { ok: false, error: `Argumento no reconocido: ${arg}` };
    const valor = argv[i + 1];
    if (valor === undefined || valor.startsWith('--')) return { ok: false, error: `Falta el valor de --${nombre}.` };
    valores[nombre] = valor;
    i++;
  }

  for (const [nombre, etiqueta] of [['correo', 'el correo'], ['nombres', 'los nombres'], ['apellidos', 'los apellidos'], ['identificacion', 'la identificación']] as const) {
    if (!valores[nombre]?.trim()) return { ok: false, error: `Falta ${etiqueta} (--${nombre}).` };
  }

  const correo = normalizarCorreo(valores.correo);
  if (!REGEX_CORREO.test(correo) || correo.length > 254) return { ok: false, error: 'Escribe un correo electrónico válido.' };

  const nombres = valores.nombres.trim().replace(/\s+/g, ' ');
  const apellidos = valores.apellidos.trim().replace(/\s+/g, ' ');
  if (nombres.length > 100 || apellidos.length > 100) return { ok: false, error: 'Los nombres y apellidos admiten hasta 100 caracteres.' };

  const tipo = valores.tipo ?? 'cedula';
  if (tipo !== 'cedula' && tipo !== 'pasaporte') return { ok: false, error: 'El tipo de identificación debe ser cedula o pasaporte.' };
  const numeroIdentificacion = normalizarIdentificacion(tipo, valores.identificacion);
  if (!numeroIdentificacion) return { ok: false, error: mensajeIdentificacionInvalida(tipo) };

  const telefono = valores.telefono?.trim() ?? '';
  if (telefono && !REGEX_TELEFONO.test(telefono)) return { ok: false, error: 'Escribe un número de teléfono válido.' };

  return { ok: true, datos: { correo, nombres, apellidos, tipoIdentificacion: tipo, numeroIdentificacion, telefono, otro } };
}
