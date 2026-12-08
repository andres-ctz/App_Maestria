import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { type FechaHoraVista, fechaHoraVista } from '../comun/zona-horaria.js';
import type { CanalNotificacion, CategoriaNotificacion } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CATALOGO, CATEGORIAS, ETIQUETAS_CATEGORIA, debeNotificar } from './catalogo.js';
import type { ActualizarConfiguracionDto, ActualizarPreferenciasDto } from './dto.js';

export interface PreferenciaVista {
  /** Categoría de §14.2; `recordatorios` es la categoría pendiente de definición institucional. */
  categoria: string;
  etiqueta: string;
  canal: CanalNotificacion;
  /** Efectivo para la persona: institución Y preferencia propia. */
  activo: boolean;
  activoInstitucion: boolean;
  editable: boolean;
  pendienteDefinicion: boolean;
}

export interface ConfiguracionVista {
  categoria: CategoriaNotificacion;
  etiqueta: string;
  activo: boolean;
  actualizadoEn: FechaHoraVista | null;
  actualizadoPor: { id: string; nombres: string; apellidos: string } | null;
}

/** Canales que alguno de los tipos activos de la categoría puede usar. */
function canalesDe(categoria: CategoriaNotificacion): CanalNotificacion[] {
  const canales = new Set<CanalNotificacion>();
  for (const d of Object.values(CATALOGO)) if (d.categoria === categoria && d.activo) d.canales.forEach((c) => canales.add(c));
  return (['interna', 'correo'] as const).filter((c) => canales.has(c));
}

const ES_CATEGORIA = (valor: string): valor is CategoriaNotificacion => (CATEGORIAS as readonly string[]).includes(valor);
const ES_CANAL = (valor: string): valor is CanalNotificacion => valor === 'interna' || valor === 'correo';

/** Preferencias personales (§14.4) y configuración institucional (§14.3). Las preferencias no se auditan (D-302). */
@Injectable()
export class PreferenciasNotificacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async preferencias(usuarioId: string): Promise<{ preferencias: PreferenciaVista[] }> {
    const [config, propias] = await Promise.all([
      this.prisma.configuracionTipoNotificacion.findMany({ select: { categoria: true, activo: true } }),
      this.prisma.preferenciaNotificacion.findMany({ where: { usuarioId }, select: { categoria: true, canal: true, activo: true } }),
    ]);
    const institucion = new Map(config.map((c) => [c.categoria, c.activo]));
    const personal = new Map(propias.map((p) => [`${p.categoria}:${p.canal}`, p.activo]));
    const filas: PreferenciaVista[] = [];
    for (const categoria of CATEGORIAS) {
      const activoInstitucion = institucion.get(categoria) ?? true;
      for (const canal of canalesDe(categoria)) {
        filas.push({
          categoria,
          etiqueta: ETIQUETAS_CATEGORIA[categoria],
          canal,
          activo: debeNotificar(activoInstitucion, personal.get(`${categoria}:${canal}`)),
          activoInstitucion,
          editable: activoInstitucion,
          pendienteDefinicion: false,
        });
      }
    }
    // Recordatorios de plazo: tipo registrado e inactivo hasta que la institución lo defina (decisión pendiente C).
    for (const canal of CATALOGO.recordatorio_plazo.canales) {
      filas.push({ categoria: 'recordatorios', etiqueta: 'Recordatorios de plazo', canal, activo: false, activoInstitucion: false, editable: false, pendienteDefinicion: true });
    }
    return { preferencias: filas };
  }

  /** Guarda las preferencias de la persona. Desactivar siempre se permite; activar lo que la institución desactivó, no. */
  async actualizarPreferencias(usuarioId: string, dto: ActualizarPreferenciasDto): Promise<{ preferencias: PreferenciaVista[] }> {
    const cambios: { categoria: CategoriaNotificacion; canal: CanalNotificacion; activo: boolean }[] = [];
    for (const p of dto.preferencias) {
      if (!ES_CATEGORIA(p.categoria) || !ES_CANAL(p.canal) || !canalesDe(p.categoria).includes(p.canal)) {
        throw new BadRequestException({ error: 'preferencia-no-valida', message: 'La categoría o el canal no existe o no aplica.' });
      }
      cambios.push({ categoria: p.categoria, canal: p.canal, activo: p.activo });
    }
    const activar = cambios.filter((c) => c.activo).map((c) => c.categoria);
    // La comprobación institucional y el guardado van en la misma transacción: no se activa lo que la institución desactiva entretanto.
    await this.prisma.$transaction(async (tx) => {
      if (activar.length) {
        // FOR SHARE: un cambio institucional simultáneo espera a que esta transacción termine.
        const filas = await tx.$queryRaw<{ activo: boolean }[]>`SELECT activo FROM configuraciones_notificacion WHERE categoria::text = ANY(${activar}::text[]) FOR SHARE`;
        if (filas.some((f) => !f.activo)) {
          throw new ConflictException({ error: 'desactivada-por-la-institucion', message: 'La institución desactivó esta categoría: no se puede activar.' });
        }
      }
      for (const c of cambios) {
        await tx.preferenciaNotificacion.upsert({
          where: { usuarioId_categoria_canal: { usuarioId, categoria: c.categoria, canal: c.canal } },
          create: { usuarioId, categoria: c.categoria, canal: c.canal, activo: c.activo },
          update: { activo: c.activo, actualizadoEn: new Date() },
        });
      }
    });
    return this.preferencias(usuarioId);
  }

  async configuracion(): Promise<{ categorias: ConfiguracionVista[] }> {
    const filas = await this.prisma.configuracionTipoNotificacion.findMany();
    const autores = await this.prisma.usuario.findMany({
      where: { id: { in: [...new Set(filas.flatMap((f) => (f.actualizadoPorId ? [f.actualizadoPorId] : [])))] } },
      select: { id: true, nombres: true, apellidos: true },
    });
    const porCategoria = new Map(filas.map((f) => [f.categoria, f]));
    return {
      categorias: CATEGORIAS.map((categoria) => {
        const f = porCategoria.get(categoria);
        return {
          categoria,
          etiqueta: ETIQUETAS_CATEGORIA[categoria],
          activo: f?.activo ?? true,
          actualizadoEn: f ? fechaHoraVista(f.actualizadoEn) : null,
          actualizadoPor: autores.find((a) => a.id === f?.actualizadoPorId) ?? null,
        };
      }),
    };
  }

  /** Activa o desactiva categorías (§14.3). Lo ya creado se conserva (§14.4). Auditado en la misma transacción (D-302). */
  async actualizarConfiguracion(actor: { id: string; direccionIp?: string | null }, dto: ActualizarConfiguracionDto): Promise<{ categorias: ConfiguracionVista[] }> {
    const nuevo = new Map<CategoriaNotificacion, boolean>();
    for (const c of dto.categorias) {
      if (!ES_CATEGORIA(c.categoria) || nuevo.has(c.categoria)) {
        throw new BadRequestException({ error: 'categoria-no-valida', message: 'La categoría no existe o está repetida.' });
      }
      nuevo.set(c.categoria, c.activo);
    }
    await this.prisma.$transaction(async (tx) => {
      const actuales = await tx.configuracionTipoNotificacion.findMany({ where: { categoria: { in: [...nuevo.keys()] } } });
      const anterior = new Map(actuales.map((a) => [a.categoria, a.activo]));
      const anteriorAuditado: Record<string, boolean> = {};
      const nuevoAuditado: Record<string, boolean> = {};
      for (const [categoria, activo] of nuevo) {
        const previo = anterior.get(categoria) ?? true;
        if (previo === activo && anterior.has(categoria)) continue;
        await tx.configuracionTipoNotificacion.upsert({
          where: { categoria },
          create: { categoria, activo, actualizadoPorId: actor.id },
          update: { activo, actualizadoPorId: actor.id, actualizadoEn: new Date() },
        });
        if (previo !== activo) {
          anteriorAuditado[categoria] = previo;
          nuevoAuditado[categoria] = activo;
        }
      }
      if (Object.keys(nuevoAuditado).length) {
        await this.auditoria.registrar(
          { actorId: actor.id, accion: 'notificacion.configuracion_actualizada', recurso: 'configuracion_notificacion', valorAnterior: anteriorAuditado, valorNuevo: nuevoAuditado, direccionIp: actor.direccionIp },
          tx,
        );
      }
    });
    return this.configuracion();
  }
}
