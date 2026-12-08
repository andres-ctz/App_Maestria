import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EstadoUsuario, Prisma, Rol } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { mensajeIdentificacionInvalida, normalizarIdentificacion } from '../comun/identificacion.js';
import { normalizarCorreo } from '../auth/credenciales.js';
import { HORAS_VIGENCIA_ACTIVACION, TokensCuentaService } from '../auth/tokens-cuenta.service.js';
import { finalizarAsignacionesVigentes } from '../cursos/alcance-tutor.js';
import { CorreoService } from '../correo/correo.service.js';
import { MarcaCorreoService } from '../correo/marca-correo.service.js';
import { correoActivacion } from '../correo/plantillas.js';
import type { DatosAdministradorInicial } from '../cli/argumentos.js';
import type { CrearUsuarioDto, ListarUsuariosDto } from './dto/usuarios.dto.js';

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
  /** Cuenta creada por el administrador que todavía no creó su contraseña. */
  activacionPendiente: boolean;
  ultimoAccesoEn: string | null;
  /** Cuándo se anonimizó la cuenta (retención, D-405, D-411); nulo si no lo está. */
  anonimizadoEn: string | null;
  creadoEn: string;
}

export interface Actor {
  id: string;
  direccionIp?: string | null;
}

/** §2.9: como mucho dos cuentas administrativas protegidas (D-428). */
export const MAXIMO_CUENTAS_PROTEGIDAS = 2;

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
  // Solo para saber si la activación está pendiente: el hash nunca sale del servicio.
  contrasenaHash: true,
  ultimoAccesoEn: true,
  anonimizadoEn: true,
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
    activacionPendiente: u.contrasenaHash === null,
    ultimoAccesoEn: u.ultimoAccesoEn?.toISOString() ?? null,
    anonimizadoEn: u.anonimizadoEn?.toISOString() ?? null,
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
    private readonly tokens: TokensCuentaService,
    private readonly correo: CorreoService,
    private readonly marcaCorreo?: MarcaCorreoService,
  ) {}

  /**
   * Alta de una cuenta institucional (§2.6). La cuenta nace sin contraseña: la persona recibe un
   * enlace para crearla, porque el administrador no puede establecerla (§2.8). Nunca crea cuentas
   * protegidas: esas se crean en la instalación inicial (§2.9).
   */
  async crear(actor: Actor, dto: CrearUsuarioDto): Promise<UsuarioAdmin> {
    const correo = normalizarCorreo(dto.correo);
    const nombres = dto.nombres.trim().replace(/\s+/g, ' ');
    const apellidos = dto.apellidos.trim().replace(/\s+/g, ' ');
    const numeroIdentificacion = normalizarIdentificacion(dto.tipoIdentificacion, dto.numeroIdentificacion);
    const roles = ordenarRoles([...new Set(dto.roles)]);

    if (!nombres || !apellidos) {
      throw new BadRequestException({ error: 'datos-incompletos', mensaje: 'Escribe los nombres y apellidos.' });
    }
    if (!numeroIdentificacion) {
      throw new BadRequestException({
        error: 'identificacion-invalida',
        mensaje: mensajeIdentificacionInvalida(dto.tipoIdentificacion),
      });
    }
    const [porCorreo, porIdentificacion] = await Promise.all([
      this.prisma.usuario.findUnique({ where: { correo }, select: { id: true } }),
      this.prisma.usuario.findUnique({
        where: { tipoIdentificacion_numeroIdentificacion: { tipoIdentificacion: dto.tipoIdentificacion, numeroIdentificacion } },
        select: { id: true },
      }),
    ]);
    if (porCorreo) throw conflicto('correo-registrado', 'Ya existe una cuenta con este correo.');
    if (porIdentificacion) throw conflicto('identificacion-registrada', 'Ya existe una cuenta con esta identificación.');

    const usuarioId = await this.prisma.$transaction(async (tx) => {
      const usuario = await tx.usuario.create({
        data: {
          tipoIdentificacion: dto.tipoIdentificacion,
          numeroIdentificacion,
          nombres,
          apellidos,
          correo,
          telefono: dto.telefono.trim(),
          roles: { create: roles.map((rol) => ({ rol, asignadoPorId: actor.id })) },
        },
        select: { id: true },
      });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'usuario.creado',
          recurso: 'usuario',
          recursoId: usuario.id,
          valorNuevo: { correo, roles, origen: 'alta-institucional' },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return usuario.id;
    });

    await this.enviarActivacion(usuarioId, nombres, correo);
    return this.buscar(usuarioId);
  }

  /**
   * Primer administrador de una instalación nueva (D-385, `pnpm crear-administrador`): cuenta protegida, sin contraseña, con el correo de
   * activación de siempre. Sin actor: la auditoría la registra como acción del sistema. Se niega si ya hay un administrador activo, salvo `otro`.
   */
  async crearAdministradorInicial(datos: DatosAdministradorInicial): Promise<UsuarioAdmin> {
    // D-428: como mucho dos cuentas protegidas (§2.9); `--otro` no lo salta.
    if ((await this.prisma.usuario.count({ where: { protegida: true } })) >= MAXIMO_CUENTAS_PROTEGIDAS) {
      throw conflicto('maximo-cuentas-protegidas', `Ya existen ${MAXIMO_CUENTAS_PROTEGIDAS} cuentas protegidas: no se pueden crear más.`);
    }
    if (!datos.otro) {
      const existente = await this.prisma.usuario.count({ where: { estado: 'activo', roles: { some: { rol: 'administrador' } } } });
      if (existente > 0) {
        throw conflicto('administrador-existente', 'Ya existe un administrador activo. Usa --otro si de verdad necesitas crear otro.');
      }
    }
    const { correo, nombres, apellidos, tipoIdentificacion, numeroIdentificacion } = datos;
    const [porCorreo, porIdentificacion] = await Promise.all([
      this.prisma.usuario.findUnique({ where: { correo }, select: { id: true } }),
      this.prisma.usuario.findUnique({
        where: { tipoIdentificacion_numeroIdentificacion: { tipoIdentificacion, numeroIdentificacion } },
        select: { id: true },
      }),
    ]);
    if (porCorreo) throw conflicto('correo-registrado', 'Ya existe una cuenta con este correo.');
    if (porIdentificacion) throw conflicto('identificacion-registrada', 'Ya existe una cuenta con esta identificación.');

    const usuarioId = await this.prisma.$transaction(async (tx) => {
      const usuario = await tx.usuario.create({
        data: {
          tipoIdentificacion,
          numeroIdentificacion,
          nombres,
          apellidos,
          correo,
          telefono: datos.telefono,
          protegida: true,
          roles: { create: [{ rol: 'administrador' }] },
        },
        select: { id: true },
      });
      await this.auditoria.registrar(
        {
          actorId: null,
          accion: 'usuario.creado',
          recurso: 'usuario',
          recursoId: usuario.id,
          valorNuevo: { correo, roles: ['administrador'], origen: 'instalacion-inicial' },
        },
        tx,
      );
      return usuario.id;
    });

    await this.enviarActivacion(usuarioId, nombres, correo);
    return this.buscar(usuarioId);
  }

  /** Reenvía el enlace de activación a una cuenta que todavía no creó su contraseña. */
  async reenviarActivacion(actor: Actor, usuarioId: string): Promise<UsuarioAdmin> {
    const actual = await this.buscar(usuarioId);
    if (!actual.activacionPendiente) {
      throw conflicto('ya-activada', 'Esta cuenta ya tiene contraseña. Si la olvidó, puede recuperarla desde el inicio de sesión.');
    }
    if (actual.estado !== 'activo') throw conflicto('cuenta-desactivada', 'Reactiva la cuenta antes de reenviar la activación.');

    await this.enviarActivacion(usuarioId, actual.nombres, actual.correo);
    await this.auditoria.registrar({
      actorId: actor.id,
      accion: 'usuario.activacion_reenviada',
      recurso: 'usuario',
      recursoId: usuarioId,
      direccionIp: actor.direccionIp,
    });
    return actual;
  }

  private async enviarActivacion(usuarioId: string, nombres: string, correo: string): Promise<void> {
    const token = await this.tokens.emitir(usuarioId, 'establecer_contrasena', HORAS_VIGENCIA_ACTIVACION * 3_600_000);
    await this.correo.enviar(
      correoActivacion(nombres, correo, this.tokens.enlaceNuevaContrasena(token), HORAS_VIGENCIA_ACTIVACION, await this.marcaCorreo?.marcaParaCorreos()),
    );
  }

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
      // D-092: sin el rol tutor sus asignaciones vigentes se finalizan. El bloqueo FOR UPDATE coincide con el FOR SHARE de quien lo asigna.
      if (quitar.includes('tutor')) {
        await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${usuarioId} FOR UPDATE`;
        await finalizarAsignacionesVigentes(tx, this.auditoria, { tutorId: usuarioId }, 'Se retiró el rol de tutor', actor);
      }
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

  /** D-092: desactivar no bloquea; el controlador avisa cuántas asignaciones de tutor vigentes (activas o suspendidas) tiene la cuenta. */
  async asignacionesTutorVigentes(usuarioId: string): Promise<number> {
    return this.prisma.asignacionTutor.count({ where: { tutorId: usuarioId, estado: { in: ['activa', 'suspendida'] } } });
  }

  /** Reactivar no restaura asignaciones suspendidas o finalizadas (§2.10); solo devuelve el acceso. */
  async reactivar(actor: Actor, usuarioId: string, motivo?: string): Promise<UsuarioAdmin> {
    const actual = await this.buscar(usuarioId);
    if (actual.anonimizadoEn) throw conflicto('cuenta-anonimizada', 'Una cuenta anonimizada no se puede reactivar.');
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
