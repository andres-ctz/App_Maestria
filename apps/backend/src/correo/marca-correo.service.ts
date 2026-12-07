import { Injectable, Logger } from '@nestjs/common';
import { MARCA_PREDETERMINADA, type MarcaCorreo } from '../comun/marca.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Nombre y unidad de la institución para los correos (D-382). Vive en el módulo de correo, y no en `InstitucionService`, para que
 * `AuthModule` pueda usarlo sin importar `InstitucionModule` (que ya importa `AuthModule`: sería una dependencia circular).
 */
@Injectable()
export class MarcaCorreoService {
  private readonly logger = new Logger(MarcaCorreoService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Nunca falla: si no se puede leer, se usa el respaldo y el correo sale igual. */
  async marcaParaCorreos(): Promise<MarcaCorreo> {
    try {
      const f = await this.prisma.configuracionInstitucional.findUnique({ where: { id: 'institucion' }, select: { nombre: true, unidad: true } });
      if (!f?.nombre?.trim()) return MARCA_PREDETERMINADA;
      return { nombre: f.nombre, unidad: f.unidad?.trim() ? f.unidad : null };
    } catch (e) {
      this.logger.warn(`No se pudo leer la identidad institucional; el correo usa la marca predeterminada: ${String(e)}`);
      return MARCA_PREDETERMINADA;
    }
  }
}
