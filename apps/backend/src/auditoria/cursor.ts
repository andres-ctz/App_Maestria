import { BadRequestException } from '@nestjs/common';

export interface CursorAuditoria {
  creadoEn: Date;
  id: string;
}

/** Cursor opaco (D-332): base64url de «iso|id». */
export function codificarCursor(c: CursorAuditoria): string {
  return Buffer.from(`${c.creadoEn.toISOString()}|${c.id}`, 'utf8').toString('base64url');
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export function decodificarCursor(texto: string): CursorAuditoria {
  const error = () => new BadRequestException({ error: 'cursor-invalido', mensaje: 'El cursor de paginación no es válido.' });
  if (!/^[A-Za-z0-9_-]+$/.test(texto)) throw error();
  const partes = Buffer.from(texto, 'base64url').toString('utf8').split('|');
  if (partes.length !== 2) throw error();
  const [iso, id] = partes as [string, string];
  if (!ISO.test(iso) || !ID.test(id)) throw error();
  const creadoEn = new Date(iso);
  if (Number.isNaN(creadoEn.getTime()) || creadoEn.toISOString() !== iso) throw error();
  return { creadoEn, id };
}
