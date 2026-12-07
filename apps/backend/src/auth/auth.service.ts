import { ForbiddenException, Injectable, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ErrorAutenticacion, UsuarioSesion } from './auth.types.js';
import {
  INACTIVIDAD_MAXIMA_MS,
  INTERVALO_ACTUALIZACION_ACTIVIDAD_MS,
  generarTokenSesion,
  hashContrasena,
  hashToken,
  normalizarCorreo,
  verificarContrasena,
} from './credenciales.js';

const MENSAJES: Record<ErrorAutenticacion, string> = {
  credenciales: 'El correo o la contraseña no son correctos.',
  desactivada: 'Esta cuenta está desactivada. Contacta al administrador.',
  'correo-no-verificado': 'Debes verificar tu correo electrónico antes de iniciar sesión.',
  'sesion-no-valida': 'No hay una sesión activa.',
  'sesion-expirada': 'La sesión terminó por inactividad. Vuelve a iniciar sesión.',
};

function noAutorizado(error: ErrorAutenticacion): UnauthorizedException {
  return new UnauthorizedException({ error, mensaje: MENSAJES[error] });
}

function prohibido(error: ErrorAutenticacion): ForbiddenException {
  return new ForbiddenException({ error, mensaje: MENSAJES[error] });
}

const seleccionUsuario = {
  id: true,
  nombres: true,
  apellidos: true,
  correo: true,
  estado: true,
  protegida: true,
  roles: { select: { rol: true }, orderBy: { rol: 'asc' } },
} as const;

type UsuarioConRoles = {
  id: string;
  nombres: string;
  apellidos: string;
  correo: string;
  estado: UsuarioSesion['estado'];
  protegida: boolean;
  roles: { rol: UsuarioSesion['roles'][number] }[];
};

function aUsuarioSesion(u: UsuarioConRoles): UsuarioSesion {
  return {
    id: u.id,
    nombres: u.nombres,
    apellidos: u.apellidos,
    correo: u.correo,
    roles: u.roles.map((r) => r.rol),
    estado: u.estado,
    protegida: u.protegida,
  };
}

export interface ContextoCliente {
  direccionIp?: string;
  agenteUsuario?: string;
}

@Injectable()
export class AuthService implements OnModuleInit {
  /**
   * Hash de relleno: cuando el correo no existe se verifica contra él, para que la respuesta
   * tarde lo mismo y no revele qué correos están registrados.
   */
  private hashRelleno = '';

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    this.hashRelleno = await hashContrasena('relleno-no-es-una-contrasena-1A');
  }

  async iniciarSesion(
    correo: string,
    contrasena: string,
    cliente: ContextoCliente = {},
  ): Promise<{ token: string; usuario: UsuarioSesion }> {
    const encontrado = await this.prisma.usuario.findUnique({
      where: { correo: normalizarCorreo(correo) },
      select: { ...seleccionUsuario, contrasenaHash: true, correoVerificadoEn: true },
    });

    if (!encontrado?.contrasenaHash) {
      await verificarContrasena(this.hashRelleno, contrasena);
      throw noAutorizado('credenciales');
    }
    if (!(await verificarContrasena(encontrado.contrasenaHash, contrasena))) {
      throw noAutorizado('credenciales');
    }
    // Estos motivos solo se revelan a quien ya demostró conocer la contraseña.
    if (encontrado.estado !== 'activo') throw prohibido('desactivada');
    if (!encontrado.correoVerificadoEn) throw prohibido('correo-no-verificado');

    const token = generarTokenSesion();
    const ahora = new Date();
    await this.prisma.$transaction([
      this.prisma.sesion.create({
        data: {
          usuarioId: encontrado.id,
          tokenHash: hashToken(token),
          creadaEn: ahora,
          ultimaActividadEn: ahora,
          direccionIp: cliente.direccionIp?.slice(0, 64),
          agenteUsuario: cliente.agenteUsuario?.slice(0, 512),
        },
      }),
      this.prisma.usuario.update({ where: { id: encontrado.id }, data: { ultimoAccesoEn: ahora } }),
    ]);

    return { token, usuario: await this.conSituacion(aUsuarioSesion(encontrado)) };
  }

  /**
   * Valida el token de la cookie: la sesión debe existir, no estar revocada, no superar los
   * 30 minutos de inactividad y pertenecer a una cuenta activa. Si es válida, renueva la actividad.
   */
  async validarSesion(token: string | undefined): Promise<{ sesionId: string; usuario: UsuarioSesion }> {
    if (!token) throw noAutorizado('sesion-no-valida');

    const sesion = await this.prisma.sesion.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { id: true, revocadaEn: true, ultimaActividadEn: true, usuario: { select: seleccionUsuario } },
    });
    if (!sesion || sesion.revocadaEn) throw noAutorizado('sesion-no-valida');

    const ahora = Date.now();
    const inactividad = ahora - sesion.ultimaActividadEn.getTime();
    if (inactividad > INACTIVIDAD_MAXIMA_MS) {
      await this.revocar(sesion.id);
      throw noAutorizado('sesion-expirada');
    }
    if (sesion.usuario.estado !== 'activo') {
      await this.revocar(sesion.id);
      throw noAutorizado('sesion-no-valida');
    }
    if (inactividad > INTERVALO_ACTUALIZACION_ACTIVIDAD_MS) {
      await this.prisma.sesion.update({ where: { id: sesion.id }, data: { ultimaActividadEn: new Date(ahora) } });
    }

    return { sesionId: sesion.id, usuario: await this.conSituacion(aUsuarioSesion(sesion.usuario)) };
  }

  /**
   * Para quien tiene el rol postulante: si tiene una matrícula vigente (D-065) o finalizada. Con el curso Finalizado la matrícula
   * pasa a Finalizada y el estudiante sigue viendo su curso en solo lectura (D-094, D-100) y descargando su reporte final (D-388).
   */
  private async conSituacion(usuario: UsuarioSesion): Promise<UsuarioSesion> {
    if (!usuario.roles.includes('postulante')) return usuario;
    const visibles = await this.prisma.matricula.count({ where: { estudianteId: usuario.id, estado: { in: ['vigente', 'finalizada'] } } });
    return { ...usuario, situacion: { tieneMatricula: visibles > 0 } };
  }

  /** Cierra la sesión del token indicado. No falla si el token no existe o ya estaba cerrada. */
  async cerrarSesion(token: string | undefined): Promise<void> {
    if (!token) return;
    await this.prisma.sesion.updateMany({
      where: { tokenHash: hashToken(token), revocadaEn: null },
      data: { revocadaEn: new Date() },
    });
  }

  private async revocar(sesionId: string): Promise<void> {
    await this.prisma.sesion.updateMany({
      where: { id: sesionId, revocadaEn: null },
      data: { revocadaEn: new Date() },
    });
  }
}
