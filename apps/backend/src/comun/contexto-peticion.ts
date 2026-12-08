import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

/** Datos de la petición HTTP en curso que la auditoría guarda como contexto (§16.3, D-329). */
export interface ContextoPeticion {
  direccionIp: string | null;
  agenteUsuario: string | null;
}

const almacen = new AsyncLocalStorage<ContextoPeticion>();

/** Máximo de caracteres del agente de usuario que se guardan. */
export const MAX_AGENTE_USUARIO = 512;

/** Contexto de la petición en curso; `undefined` fuera de una petición (procesos del temporizador). */
export function contextoPeticion(): ContextoPeticion | undefined {
  return almacen.getStore();
}

/** Ejecuta `fn` con un contexto dado (lo usan el middleware y las pruebas). */
export function conContextoPeticion<T>(contexto: ContextoPeticion, fn: () => T): T {
  return almacen.run(contexto, fn);
}

/**
 * Middleware de Express: la IP sale de `req.ip` (Express aplica `trust proxy`, así que solo se confía en
 * `X-Forwarded-For` si la petición llega de un proxy de confianza) y el agente del encabezado `User-Agent`.
 */
export function middlewareContextoPeticion(req: Request, _res: Response, siguiente: NextFunction): void {
  const agente = req.get('user-agent');
  conContextoPeticion(
    { direccionIp: req.ip ?? null, agenteUsuario: agente ? agente.slice(0, MAX_AGENTE_USUARIO) : null },
    siguiente,
  );
}
