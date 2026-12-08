import type { NextFunction, Request, Response } from 'express';
import { conContextoPeticion, contextoPeticion, MAX_AGENTE_USUARIO, middlewareContextoPeticion } from './contexto-peticion.js';

function peticion(ip: string | undefined, agente?: string): Request {
  return { ip, get: (n: string) => (n.toLowerCase() === 'user-agent' ? agente : undefined) } as unknown as Request;
}

describe('contexto de la petición (D-329)', () => {
  it('fuera de una petición no hay contexto (procesos del temporizador: IP y agente nulos)', () => {
    expect(contextoPeticion()).toBeUndefined();
  });

  it('el middleware expone la IP de req.ip y el agente durante toda la petición, también tras esperar', async () => {
    let visto: unknown;
    const siguiente: NextFunction = () => {
      void (async () => {
        await new Promise((r) => setTimeout(r, 5));
        visto = contextoPeticion();
      })();
    };
    middlewareContextoPeticion(peticion('203.0.113.7', 'Navegador/1.0'), {} as Response, siguiente);
    await new Promise((r) => setTimeout(r, 20));
    expect(visto).toEqual({ direccionIp: '203.0.113.7', agenteUsuario: 'Navegador/1.0' });
    expect(contextoPeticion()).toBeUndefined();
  });

  it('recorta el agente a 512 caracteres y acepta peticiones sin IP ni agente', () => {
    let largo: string | null = null;
    middlewareContextoPeticion(peticion('::1', 'x'.repeat(900)), {} as Response, () => {
      largo = contextoPeticion()?.agenteUsuario ?? null;
    });
    expect(largo).toHaveLength(MAX_AGENTE_USUARIO);
    let vacio: unknown;
    middlewareContextoPeticion(peticion(undefined), {} as Response, () => {
      vacio = contextoPeticion();
    });
    expect(vacio).toEqual({ direccionIp: null, agenteUsuario: null });
  });

  it('dos peticiones simultáneas no mezclan su contexto', async () => {
    const ips: string[] = [];
    const una = (ip: string, ms: number) =>
      conContextoPeticion({ direccionIp: ip, agenteUsuario: null }, async () => {
        await new Promise((r) => setTimeout(r, ms));
        ips.push(contextoPeticion()!.direccionIp!);
      });
    await Promise.all([una('10.0.0.1', 15), una('10.0.0.2', 1)]);
    expect(ips).toEqual(['10.0.0.2', '10.0.0.1']);
  });
});
