import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { esSvg } from '../archivos/validacion.js';
import { validarSvg } from './svg.js';

/** Límites técnicos del logotipo (D-364); el tope general de archivos (D-049) no cambia. */
export const LOGOTIPO_TAMANO_MAXIMO = 2 * 1024 * 1024;
export const LOGOTIPO_PIXELES_MAXIMOS = 4096 * 4096;
export const LOGOTIPO_LADO_MAXIMO = 512;

let configurado = false;

/**
 * Deja habilitados solo los cargadores de PNG, JPEG y SVG desde búfer (D-377): TIFF, GIF, WebP, HEIF, PDF y el resto de libvips quedan
 * bloqueados. Se llama antes de cada uso porque es idempotente y barato; la memoria caché de libvips se desactiva (sin estado entre subidas).
 */
export function configurarSharp(): void {
  if (configurado) return;
  sharp.block({ operation: ['VipsForeignLoad'] });
  sharp.unblock({ operation: ['VipsForeignLoadJpegBuffer', 'VipsForeignLoadPngBuffer', 'VipsForeignLoadSvgBuffer'] });
  sharp.cache(false);
  sharp.concurrency(1);
  configurado = true;
}

export interface LogotipoProcesado {
  png: Buffer;
  ancho: number;
  alto: number;
}

const invalido = (error: string, mensaje: string) => new BadRequestException({ error, mensaje });

/**
 * Convierte el logotipo validado (PNG, JPG o SVG) en un PNG de máximo 512×512 que mantiene las proporciones y no amplía los
 * rasters (§3.2). Un SVG se valida con la lista blanca (se rechaza, no se limpia) y se rasteriza a 512 px de lado mayor.
 */
export async function procesarLogotipo(contenido: Buffer): Promise<LogotipoProcesado> {
  configurarSharp();
  const svg = esSvg(contenido);
  if (svg) {
    const resultado = validarSvg(contenido);
    if (!resultado.ok) throw invalido('svg-no-permitido', `El SVG no cumple las reglas de seguridad: ${resultado.motivo}.`);
  }
  const opciones = { failOn: 'warning', limitInputPixels: LOGOTIPO_PIXELES_MAXIMOS, unlimited: false } as const;
  try {
    let densidad: number | undefined;
    if (svg) {
      // Se rasteriza con densidad suficiente para que el lado mayor llegue a 512 px y el vector no salga borroso.
      // Solo se leen las dimensiones declaradas (no se rasteriza): un SVG vectorial grande no se rechaza por el límite de píxeles.
      const m = await sharp(contenido, { failOn: 'warning', limitInputPixels: false, density: 72 }).metadata();
      const lado = Math.max(m.width ?? 1, m.height ?? 1);
      densidad = Math.min(2400, Math.max(1, Math.ceil((72 * LOGOTIPO_LADO_MAXIMO) / lado)));
    }
    const { data, info } = await sharp(contenido, { ...opciones, ...(densidad ? { density: densidad } : {}) })
      .rotate()
      .resize({ width: LOGOTIPO_LADO_MAXIMO, height: LOGOTIPO_LADO_MAXIMO, fit: 'inside', withoutEnlargement: !svg })
      .toColourspace('srgb')
      .png()
      .toBuffer({ resolveWithObject: true });
    return { png: data, ancho: info.width, alto: info.height };
  } catch (e) {
    const texto = e instanceof Error ? e.message : '';
    if (/pixel limit|exceeds/i.test(texto)) throw invalido('imagen-demasiado-grande', 'La imagen supera los 4096 × 4096 píxeles.');
    throw invalido('imagen-no-valida', 'No se pudo leer la imagen: está dañada o no es un PNG, JPG o SVG válido.');
  }
}
