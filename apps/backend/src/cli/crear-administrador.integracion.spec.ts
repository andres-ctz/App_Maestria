import { randomInt } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { TokensCuentaService } from '../auth/tokens-cuenta.service.js';
import type { CorreoService } from '../correo/correo.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsuariosService } from '../usuarios/usuarios.service.js';
import { parsearArgumentos, type DatosAdministradorInicial } from './argumentos.js';

const jest = import.meta.jest;

/** `crear-administrador` contra la base local (solo con PRUEBAS_BD=true). Los eventos de auditoría son inalterables y permanecen. */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('crearAdministradorInicial (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let servicio: UsuariosService;
  const enviar = jest.fn(async () => ({ ok: true }));
  const sufijo = String(randomInt(10_000_000, 99_999_999));
  const datos = (extra: Partial<DatosAdministradorInicial> = {}): DatosAdministradorInicial => {
    const r = parsearArgumentos(['--correo', `inicial.${sufijo}@posgrado.example`, '--nombres', 'Ana', '--apellidos', 'Prueba', '--identificacion', `99${sufijo}`, '--otro']);
    if (!r.ok) throw new Error(r.error);
    return { ...r.datos, ...extra };
  };

  beforeAll(() => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    const config = { getOrThrow: () => process.env.DATABASE_URL, get: (_: string, d: string) => d } as unknown as ConfigService;
    prisma = new PrismaService(config);
    // El seed ya deja las dos cuentas protegidas que admite D-428: para probar el alta se oculta ese recuento (la negativa se prueba aparte).
    const sinTope = new Proxy(prisma, {
      get: (destino, clave) => {
        const valor = Reflect.get(destino, clave, destino) as unknown;
        if (clave !== 'usuario') return typeof valor === 'function' ? valor.bind(destino) : valor;
        const usuario = valor as PrismaService['usuario'];
        return new Proxy(usuario, {
          get: (u, c) => (c === 'count' ? (args?: { where?: { protegida?: boolean } }) => (args?.where?.protegida ? Promise.resolve(0) : u.count(args as never)) : Reflect.get(u, c, u) as unknown),
        });
      },
    });
    servicio = new UsuariosService(sinTope, new AuditoriaService(prisma), new TokensCuentaService(prisma, config), { enviar } as unknown as CorreoService);
  });

  afterAll(async () => {
    if (!prisma) return;
    const u = await prisma.usuario.findUnique({ where: { correo: `inicial.${sufijo}@posgrado.example` }, select: { id: true } });
    if (u) {
      await prisma.tokenCuenta.deleteMany({ where: { usuarioId: u.id } });
      await prisma.usuarioRol.deleteMany({ where: { usuarioId: u.id } });
      await prisma.usuario.delete({ where: { id: u.id } });
    }
    await prisma.$disconnect();
  });

  it('crea la cuenta protegida, sin contraseña, con auditoría del sistema y envía la activación; repetirla da conflicto', async () => {
    const creada = await servicio.crearAdministradorInicial(datos());
    expect(creada).toMatchObject({ roles: ['administrador'], protegida: true, activacionPendiente: true, estado: 'activo' });
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(await prisma.tokenCuenta.count({ where: { usuarioId: creada.id, tipo: 'establecer_contrasena', usadoEn: null } })).toBe(1);
    const evento = await prisma.auditoria.findFirstOrThrow({ where: { recurso: 'usuario', recursoId: creada.id } });
    expect(evento).toMatchObject({ actorId: null, accion: 'usuario.creado' });
    await expect(servicio.crearAdministradorInicial(datos())).rejects.toMatchObject({ response: { error: 'correo-registrado' } });
    await expect(servicio.crearAdministradorInicial(datos({ correo: `otro.${sufijo}@posgrado.example` }))).rejects.toMatchObject({
      response: { error: 'identificacion-registrada' },
    });
  });

  it('se niega, con o sin --otro, si ya hay dos cuentas protegidas (D-428)', async () => {
    const real = new UsuariosService(prisma, new AuditoriaService(prisma), {} as TokensCuentaService, { enviar } as unknown as CorreoService);
    const protegidas = await prisma.usuario.count({ where: { protegida: true } });
    // El seed deja las dos cuentas protegidas; si faltan, la prueba debe fallar y no pasar en vacío.
    expect(protegidas).toBeGreaterThanOrEqual(2);
    await expect(real.crearAdministradorInicial(datos({ correo: `y.${sufijo}@posgrado.example` }))).rejects.toMatchObject({ response: { error: 'maximo-cuentas-protegidas' } });
    await expect(real.crearAdministradorInicial(datos({ otro: false, correo: `z.${sufijo}@posgrado.example` }))).rejects.toMatchObject({ response: { error: 'maximo-cuentas-protegidas' } });
  });

  it('sin --otro se niega si ya hay un administrador activo', async () => {
    await expect(servicio.crearAdministradorInicial(datos({ otro: false, correo: `x.${sufijo}@posgrado.example` }))).rejects.toMatchObject({
      response: { error: 'administrador-existente' },
    });
  });
});
