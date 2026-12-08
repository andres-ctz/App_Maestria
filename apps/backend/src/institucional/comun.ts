import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';

/** Códigos institucionales: sin espacios y en mayúsculas, para que «fca» y «FCA» sean el mismo. */
export function normalizarCodigo(codigo: string): string {
  return codigo.trim().toUpperCase();
}

export function textoObligatorio(valor: string): string {
  return valor.trim().replace(/\s+/g, ' ');
}

/** Texto opcional: vacío equivale a no tenerlo. `undefined` significa «no cambiar». */
export function textoOpcional(valor: string | null | undefined): string | null | undefined {
  if (valor === undefined) return undefined;
  const limpio = valor?.trim();
  return limpio ? limpio : null;
}

/** Fecha de calendario AAAA-MM-DD a Date (medianoche UTC), validando que exista de verdad. */
export function aFecha(valor: string, campo: string): Date {
  const fecha = new Date(`${valor}T00:00:00Z`);
  if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) {
    throw solicitudIncorrecta('fecha-invalida', `La ${campo} no es una fecha válida.`);
  }
  return fecha;
}

export function deFecha(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

export function solicitudIncorrecta(error: string, mensaje: string) {
  return new BadRequestException({ error, mensaje });
}

export function conflicto(error: string, mensaje: string) {
  return new ConflictException({ error, mensaje });
}

export function noEncontrado(mensaje: string) {
  return new NotFoundException({ error: 'no-encontrado', mensaje });
}

/** Traduce el choque con un índice único (código repetido) a un 409 legible. */
export async function conCodigoUnico<T>(operacion: () => Promise<T>, mensaje: string): Promise<T> {
  try {
    return await operacion();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw conflicto('codigo-duplicado', mensaje);
    }
    throw error;
  }
}
