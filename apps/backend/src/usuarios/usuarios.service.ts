import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EstadoUsuario, Prisma, Rol } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { ListarUsuariosDto } from './dto/usuarios.dto.js';

/** Cuenta tal como la ve el administrador. Nunca incluye el hash de la contraseña. */
export interface UsuarioAdmin {
  id: string;
  tipoIdentificacion: string;
  numeroIdentificacion: string;
  nombres: string;
  apellidos: string;
  correo: string;
  telefono: string;
  roles: Rol[];
  estado: EstadoUsuario;
  protegida: boolean;
  correoVerificado: boolean;
  ultimoAccesoEn: string | null;
  creadoEn: string;
}

export interface Actor {
  id: string;
  direccionIp?: string | null;
}

const ORDEN_ROLES: Rol[] = ['administrador', 'coordinador', 'tutor', 'postulante'];

const seleccion = {
  id: true,
  tipoIdentificacion: true,
  numeroIdentificacion: true,
  nombres: true,
  apellidos: true,
  correo: true,
  telefono: true,
  estado: true,
  protegida: true,
  correoVerificadoEn: true,
  ultimoAccesoEn: true,
  creadoEn: true,
  roles: { select: { rol: true } },
} as const;

type Fila = Prisma.UsuarioGetPayload<{ select: typeof seleccion }>;

function ordenarRoles(roles: Rol[]): Rol[] {
  return [...roles].sort((a, b) => ORDEN_ROLES.indexOf(a) - ORDEN_ROLES.indexOf(b));
}

function aUsuarioAdmin(u: Fila): UsuarioAdmin {
  return {
    id: u.id,
    tipoIdentificacion: u.tipoIdentificacion,
    numeroIdentificacion: u.numeroIdentificacion,
    nombres: u.nombres,
    apellidos: u.apellidos,
    correo: u.correo,
    telefono: u.telefono,
    roles: ordenarRoles(u.roles.map((r) => r.rol)),
    estado: u.estado,
    protegida: u.protegida,
    correoVerificado: u.correoVerificadoEn !== null,
    ultimoAccesoEn: u.ultimoAccesoEn?.toISOString() ?? null,
    creadoEn: u.creadoEn.toISOString(),
  };
}

function conflicto(error: string, mensaje: string): ConflictException {
  return new ConflictException({ error, mensaje });
}

/**
 * Gestión de cuentas por el administrador (§2.2, §2.9, §2.10). Cada cambio se audita (§16)
 * en la misma transacción. La creación de cuentas institucionales llegará en otro incremento.
 */
@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async listar(filtros: ListarUsuariosDto): Promise<{ usuarios: UsuarioAdmin[]; total: number; pagina: number; tamano: number }> {
    const pagina = filtros.pagina ?? 1;
    const tamano = filtros.tamano ?? 20;
    const texto = filtros.busqueda?.trim();
    const where: Prisma.UsuarioWhereInput = {
      ...(filtros.estado && { estado: filtros.estado }),
      ...(filtros.rol && { roles: { some: { rol: filtros.rol } } }),
      ...(texto && {
        OR: [
          { nombres: { contains: texto, mode: 'insensitive' } },
          { apellidos: { contains: texto, mode: 'insensitive' } },
          { correo: { contains: texto.toLowerCase() } },
          { numeroIdentificacion: { contains: texto } },
        ],
      }),
    };

    const [filas, total] = await this.prisma.$transaction([
      this.prisma.usuario.findMany({
        where,
        select: seleccion,
        orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }, { id: 'asc' }],
        skip: (pagina - 1) * tamano,
        take: tamano,
      }),
      this.prisma.usuario.count({ where }),
    ]);
    return { usuarios: filas.map(aUsuarioAdmin), total, pagina, tamano };
  }

  async actualizarRoles(actor: Actor, usuarioId: string, rolesNuevos: Rol[]): Promise<UsuarioAdmin> {
    const actual = await this.buscar(usuarioId);
    const anteriores = actual.roles;
    const nuevos = ordenarRoles([...new Set(rolesNuevos)]);

    if (actual.protegida && !nuevos.includes('administrador')) {
      throw conflicto('cuenta-protegida', 'Las cuentas administrativas protegidas conservan siempre el rol de administrador.');
    }
    if (actor.id === usuarioId && !nuevos.includes('administrador')) {
      throw conflicto('propia-cuenta', 'No puedes quitarte tu propio rol de administrador.');
    }

    const quitar = anteriores.filter((r) => !nuevos.includes(r));
    const anadir = nuevos.filter((r) => !anteriores.includes(r));
    if (quitar.length === 0 && anadir.length === 0) return actual;

    await this.prisma.$transaction(async (tx) => {
      if (quitar.length) await tx.usuarioRol.deleteMany({ where: { usuarioId, rol: { in: quitar } } });
      if (anadir.length) {
        await tx.usuarioRol.createMany({ data: anadir.map((rol) => ({ usuarioId, rol, asignadoPorId: actor.id })) });
      }
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'usuario.roles_actualizados',
          recurso: 'usuario',
          recursoId: usuarioId,
          valorAnterior: { roles: anteriores },
          valorNuevo: { roles: nuevos },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    // Los permisos se leen de la base en cada petición: el cambio vale desde la siguiente navegación.
    return this.buscar(usuarioId);
  }

  async desactivar(actor: Actor, usuarioId: string, motivo?: string): Promise<UsuarioAdmin> {
    const actual = await this.buscar(usuarioId);
    if (actual.protegida) {
      throw conflicto('cuenta-protegida', 'Las cuentas administrativas protegidas no se pueden desactivar.');
    }
    if (actor.id === usuarioId) {
      throw conflicto('propia-cuenta', 'No puedes desactivar tu propia cuenta.');
    }
    if (actual.estado === 'inactivo') return actual;

    const ahora = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({ where: { id: usuarioId }, data: { estado: 'inactivo' } });
      // Bloquea el acceso de inmediato: se revocan todas sus sesiones activas (§2.8, §2.10).
      const { count } = await tx.sesion.updateMany({
        where: { usuarioId, revocadaEn: null },
        data: { revocadaEn: ahora },
      });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'usuario.desactivado',
          recurso: 'usuario',
          recursoId: usuarioId,
          valorAnterior: { estado: 'activo' },
          valorNuevo: { estado: 'inactivo', sesionesRevocadas: count },
          motivo: motivo?.trim() || null,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.buscar(usuarioId);
  }

  /** Reactivar no restaura asignaciones suspendidas o finalizadas (§2.10); solo devuelve el acceso. */
  async reactivar(actor: Actor, usuarioId: string, motivo?: string): Promise<UsuarioAdmin> {
    const actual = await this.buscar(usuarioId);
    if (actual.estado === 'activo') return actual;

    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({ where: { id: usuarioId }, data: { estado: 'activo' } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'usuario.reactivado',
          recurso: 'usuario',
          recursoId: usuarioId,
          valorAnterior: { estado: 'inactivo' },
          valorNuevo: { estado: 'activo' },
          motivo: motivo?.trim() || null,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.buscar(usuarioId);
  }

  private async buscar(usuarioId: string): Promise<UsuarioAdmin> {
    const fila = await this.prisma.usuario.findUnique({ where: { id: usuarioId }, select: seleccion });
    if (!fila) throw new NotFoundException({ error: 'no-encontrado', mensaje: 'La cuenta no existe.' });
    return aUsuarioAdmin(fila);
  }
}
