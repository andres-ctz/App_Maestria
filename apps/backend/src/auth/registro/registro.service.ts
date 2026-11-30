import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditoriaService } from '../../auditoria/auditoria.service.js';
import { CorreoService } from '../../correo/correo.service.js';
import { correoCuentaExistente, correoVerificacion } from '../../correo/plantillas.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  cumplePoliticaContrasena,
  generarTokenSesion,
  hashContrasena,
  hashToken,
  normalizarCorreo,
} from '../credenciales.js';
import type { RegistroDto } from './registro.dto.js';

/** Vigencia del enlace de verificación. El v0.3 no la fija: es una decisión técnica revisable. */
export const HORAS_VIGENCIA_VERIFICACION = 24;
const VIGENCIA_MS = HORAS_VIGENCIA_VERIFICACION * 60 * 60 * 1000;

/** Mensaje único tras registrarse o pedir un reenvío: no revela si el correo ya tenía cuenta. */
export const MENSAJE_REVISA_CORREO =
  'Si los datos son correctos, te enviamos un correo con un enlace para confirmar tu cuenta. Revisa también la carpeta de correo no deseado.';

function solicitudIncorrecta(error: string, mensaje: string) {
  return new BadRequestException({ error, mensaje });
}

/** Normaliza y valida la identificación. Cédula: 10 dígitos. Pasaporte: 5 a 20 letras o números. */
export function normalizarIdentificacion(tipo: 'cedula' | 'pasaporte', numero: string): string | null {
  const limpio = numero.replace(/[\s-]/g, '').toUpperCase();
  if (tipo === 'cedula') return /^\d{10}$/.test(limpio) ? limpio : null;
  return /^[A-Z0-9]{5,20}$/.test(limpio) ? limpio : null;
}

/**
 * Registro público de postulantes y verificación del correo (§2.6).
 * - Solo crea cuentas con el rol de postulante; no se pueden elegir roles institucionales.
 * - La cuenta no puede iniciar sesión hasta confirmar el correo.
 * - Los correos se envían después de guardar: si el envío falla, la persona puede pedir otro.
 */
@Injectable()
export class RegistroService {
  private readonly logger = new Logger(RegistroService.name);
  private readonly urlFrontend: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly correo: CorreoService,
    config: ConfigService,
  ) {
    this.urlFrontend = config.get<string>('URL_FRONTEND', 'http://localhost:3000').replace(/\/+$/, '');
  }

  async registrar(dto: RegistroDto, direccionIp?: string | null): Promise<{ mensaje: string }> {
    const correo = normalizarCorreo(dto.correo);
    const nombres = dto.nombres.trim().replace(/\s+/g, ' ');
    const apellidos = dto.apellidos.trim().replace(/\s+/g, ' ');
    const numeroIdentificacion = normalizarIdentificacion(dto.tipoIdentificacion, dto.numeroIdentificacion);

    if (!nombres || !apellidos) throw solicitudIncorrecta('datos-incompletos', 'Escribe tus nombres y apellidos.');
    if (!numeroIdentificacion) {
      throw solicitudIncorrecta(
        'identificacion-invalida',
        dto.tipoIdentificacion === 'cedula'
          ? 'La cédula debe tener 10 dígitos.'
          : 'El pasaporte debe tener entre 5 y 20 letras o números.',
      );
    }
    if (!cumplePoliticaContrasena(dto.contrasena)) {
      throw solicitudIncorrecta(
        'contrasena-debil',
        'La contraseña debe tener al menos 8 caracteres, con mayúsculas, minúsculas y números.',
      );
    }

    const existente = await this.prisma.usuario.findUnique({
      where: { correo },
      select: { id: true, nombres: true, correoVerificadoEn: true, estado: true },
    });
    if (existente) {
      // No se revela en pantalla que el correo ya existe: se avisa a su dueño por correo.
      if (!existente.correoVerificadoEn && existente.estado === 'activo') {
        await this.enviarVerificacion(existente.id, existente.nombres, correo);
      } else {
        await this.correo.enviar(correoCuentaExistente(existente.nombres, correo, `${this.urlFrontend}/login`));
      }
      return { mensaje: MENSAJE_REVISA_CORREO };
    }

    const identificacionUsada = await this.prisma.usuario.findUnique({
      where: { tipoIdentificacion_numeroIdentificacion: { tipoIdentificacion: dto.tipoIdentificacion, numeroIdentificacion } },
      select: { id: true },
    });
    if (identificacionUsada) {
      throw new ConflictException({
        error: 'identificacion-registrada',
        mensaje: 'Ya existe una cuenta con esta identificación. Si es tuya, inicia sesión o recupera tu contraseña.',
      });
    }

    const contrasenaHash = await hashContrasena(dto.contrasena);
    const token = generarTokenSesion();
    let usuarioId: string;
    try {
      usuarioId = await this.prisma.$transaction(async (tx) => {
        const usuario = await tx.usuario.create({
          data: {
            tipoIdentificacion: dto.tipoIdentificacion,
            numeroIdentificacion,
            nombres,
            apellidos,
            correo,
            telefono: dto.telefono.trim(),
            contrasenaHash,
            roles: { create: { rol: 'postulante' } },
            tokens: {
              create: { tipo: 'verificacion_correo', tokenHash: hashToken(token), expiraEn: new Date(Date.now() + VIGENCIA_MS) },
            },
          },
          select: { id: true },
        });
        await this.auditoria.registrar(
          {
            actorId: usuario.id,
            accion: 'usuario.registrado',
            recurso: 'usuario',
            recursoId: usuario.id,
            valorNuevo: { roles: ['postulante'], origen: 'registro-publico' },
            direccionIp,
          },
          tx,
        );
        return usuario.id;
      });
    } catch (error) {
      // Dos registros simultáneos con el mismo correo o identificación: el índice único decide.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return { mensaje: MENSAJE_REVISA_CORREO };
      }
      throw error;
    }

    await this.correo.enviar(correoVerificacion(nombres, correo, this.enlace(token), HORAS_VIGENCIA_VERIFICACION));
    this.logger.log(`Postulante registrado (${usuarioId}).`);
    return { mensaje: MENSAJE_REVISA_CORREO };
  }

  async verificarCorreo(token: string): Promise<{ mensaje: string }> {
    const registro = await this.prisma.tokenCuenta.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { id: true, tipo: true, usadoEn: true, expiraEn: true, usuario: { select: { id: true, correoVerificadoEn: true } } },
    });
    if (!registro || registro.tipo !== 'verificacion_correo') {
      throw solicitudIncorrecta('token-invalido', 'El enlace no es válido. Pide uno nuevo.');
    }
    if (registro.usuario.correoVerificadoEn) {
      return { mensaje: 'Tu correo ya estaba confirmado. Ya puedes iniciar sesión.' };
    }
    if (registro.usadoEn) throw solicitudIncorrecta('token-invalido', 'Este enlace ya no es válido. Pide uno nuevo.');
    if (registro.expiraEn.getTime() < Date.now()) {
      throw solicitudIncorrecta('token-expirado', 'El enlace venció. Pide uno nuevo.');
    }

    const ahora = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.tokenCuenta.update({ where: { id: registro.id }, data: { usadoEn: ahora } });
      await tx.usuario.update({ where: { id: registro.usuario.id }, data: { correoVerificadoEn: ahora } });
      await this.auditoria.registrar(
        { actorId: registro.usuario.id, accion: 'usuario.correo_verificado', recurso: 'usuario', recursoId: registro.usuario.id },
        tx,
      );
    });
    return { mensaje: 'Tu correo quedó confirmado. Ya puedes iniciar sesión.' };
  }

  /** Siempre responde lo mismo, exista o no la cuenta. */
  async reenviarVerificacion(correoEntrada: string): Promise<{ mensaje: string }> {
    const correo = normalizarCorreo(correoEntrada);
    const usuario = await this.prisma.usuario.findUnique({
      where: { correo },
      select: { id: true, nombres: true, correoVerificadoEn: true, estado: true },
    });
    if (usuario && !usuario.correoVerificadoEn && usuario.estado === 'activo') {
      await this.enviarVerificacion(usuario.id, usuario.nombres, correo);
    }
    return { mensaje: MENSAJE_REVISA_CORREO };
  }

  /** Invalida los enlaces anteriores y envía uno nuevo: solo el último sirve. */
  private async enviarVerificacion(usuarioId: string, nombres: string, correo: string): Promise<void> {
    const token = generarTokenSesion();
    const ahora = new Date();
    await this.prisma.$transaction([
      this.prisma.tokenCuenta.updateMany({
        where: { usuarioId, tipo: 'verificacion_correo', usadoEn: null },
        data: { usadoEn: ahora },
      }),
      this.prisma.tokenCuenta.create({
        data: { usuarioId, tipo: 'verificacion_correo', tokenHash: hashToken(token), expiraEn: new Date(ahora.getTime() + VIGENCIA_MS) },
      }),
    ]);
    await this.correo.enviar(correoVerificacion(nombres, correo, this.enlace(token), HORAS_VIGENCIA_VERIFICACION));
  }

  private enlace(token: string): string {
    return `${this.urlFrontend}/verificar-correo?token=${encodeURIComponent(token)}`;
  }
}
