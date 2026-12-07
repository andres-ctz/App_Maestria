import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditoriaService } from '../../auditoria/auditoria.service.js';
import { CorreoService } from '../../correo/correo.service.js';
import { MarcaCorreoService } from '../../correo/marca-correo.service.js';
import { correoRecuperacion } from '../../correo/plantillas.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { cumplePoliticaContrasena, hashContrasena, hashToken, normalizarCorreo } from '../credenciales.js';
import { MINUTOS_VIGENCIA_RECUPERACION, TokensCuentaService } from '../tokens-cuenta.service.js';

/** Mensaje único al pedir la recuperación: no revela si el correo tiene cuenta. */
export const MENSAJE_RECUPERACION =
  'Si el correo corresponde a una cuenta, te enviamos un enlace para crear una contraseña nueva. Revisa también la carpeta de correo no deseado.';

function solicitudIncorrecta(error: string, mensaje: string) {
  return new BadRequestException({ error, mensaje });
}

/**
 * Contraseñas por enlace de un solo uso (§2.8):
 * - Activación: la cuenta institucional creada por el administrador recibe un enlace para crear su
 *   primera contraseña. El administrador nunca la ve ni la establece.
 * - Recuperación: la persona pide un enlace desde «¿Olvidaste tu contraseña?». Las cuentas protegidas
 *   no usan este mecanismo (§2.9): su contraseña la restablece el equipo técnico.
 */
@Injectable()
export class ContrasenaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensCuentaService,
    private readonly correo: CorreoService,
    private readonly auditoria: AuditoriaService,
    private readonly marcaCorreo?: MarcaCorreoService,
  ) {}

  async solicitarRecuperacion(correoEntrada: string): Promise<{ mensaje: string }> {
    const correo = normalizarCorreo(correoEntrada);
    const usuario = await this.prisma.usuario.findUnique({
      where: { correo },
      select: { id: true, nombres: true, estado: true, protegida: true },
    });
    if (usuario && usuario.estado === 'activo' && !usuario.protegida) {
      const token = await this.tokens.emitir(usuario.id, 'recuperacion_contrasena', MINUTOS_VIGENCIA_RECUPERACION * 60_000);
      await this.correo.enviar(
        correoRecuperacion(usuario.nombres, correo, this.tokens.enlaceNuevaContrasena(token), MINUTOS_VIGENCIA_RECUPERACION, await this.marcaCorreo?.marcaParaCorreos()),
      );
    }
    return { mensaje: MENSAJE_RECUPERACION };
  }

  /** Crea la contraseña con un enlace de activación o de recuperación. */
  async establecer(token: string, contrasena: string, direccionIp?: string | null): Promise<{ mensaje: string }> {
    const registro = await this.prisma.tokenCuenta.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true,
        tipo: true,
        usadoEn: true,
        expiraEn: true,
        usuario: { select: { id: true, estado: true, protegida: true, correoVerificadoEn: true } },
      },
    });
    const valido =
      registro &&
      (registro.tipo === 'establecer_contrasena' || registro.tipo === 'recuperacion_contrasena') &&
      !registro.usadoEn &&
      registro.usuario.estado === 'activo' &&
      !(registro.tipo === 'recuperacion_contrasena' && registro.usuario.protegida);
    if (!valido) throw solicitudIncorrecta('token-invalido', 'El enlace no es válido o ya se usó. Pide uno nuevo.');
    if (registro.expiraEn.getTime() < Date.now()) {
      throw solicitudIncorrecta('token-expirado', 'El enlace venció. Pide uno nuevo.');
    }
    if (!cumplePoliticaContrasena(contrasena)) {
      throw solicitudIncorrecta(
        'contrasena-debil',
        'La contraseña debe tener al menos 8 caracteres, con mayúsculas, minúsculas y números.',
      );
    }

    const activacion = registro.tipo === 'establecer_contrasena';
    const contrasenaHash = await hashContrasena(contrasena);
    const ahora = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.tokenCuenta.update({ where: { id: registro.id }, data: { usadoEn: ahora } });
      // Abrir el enlace del correo demuestra que la persona controla esa dirección.
      await tx.usuario.update({
        where: { id: registro.usuario.id },
        data: { contrasenaHash, ...(registro.usuario.correoVerificadoEn ? {} : { correoVerificadoEn: ahora }) },
      });
      // Una contraseña nueva cierra todas las sesiones abiertas: si alguien más tenía acceso, lo pierde.
      const { count } = await tx.sesion.updateMany({
        where: { usuarioId: registro.usuario.id, revocadaEn: null },
        data: { revocadaEn: ahora },
      });
      await this.auditoria.registrar(
        {
          actorId: registro.usuario.id,
          accion: activacion ? 'usuario.contrasena_establecida' : 'usuario.contrasena_restablecida',
          recurso: 'usuario',
          recursoId: registro.usuario.id,
          valorNuevo: { sesionesRevocadas: count },
          direccionIp,
        },
        tx,
      );
    });
    return {
      mensaje: activacion
        ? 'Tu cuenta quedó activada. Ya puedes iniciar sesión.'
        : 'Tu contraseña se cambió y se cerraron las sesiones abiertas. Ya puedes iniciar sesión.',
    };
  }
}
