import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard.js';

function contexto(roles: string[] | undefined, requeridos: string[] | undefined): { guard: RolesGuard; ctx: ExecutionContext } {
  const reflector = { getAllAndOverride: () => requeridos } as unknown as Reflector;
  const ctx = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ usuario: roles ? { roles } : undefined }) }),
  } as unknown as ExecutionContext;
  return { guard: new RolesGuard(reflector), ctx };
}

describe('RolesGuard', () => {
  it('deja pasar si la ruta no exige roles', () => {
    const { guard, ctx } = contexto(['postulante'], undefined);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('deja pasar si la cuenta tiene alguno de los roles exigidos', () => {
    const { guard, ctx } = contexto(['tutor', 'administrador'], ['administrador']);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('rechaza con 403 si la cuenta no tiene el rol o no hay usuario', () => {
    const a = contexto(['coordinador'], ['administrador']);
    expect(() => a.guard.canActivate(a.ctx)).toThrow(ForbiddenException);
    const b = contexto(undefined, ['administrador']);
    expect(() => b.guard.canActivate(b.ctx)).toThrow(ForbiddenException);
  });
});
