import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { normalizarCorreo } from '../auth/credenciales.js';
import { finDelDiaEnZona, fechaHoraVista, instanteEnZona, type FechaHoraVista } from '../comun/zona-horaria.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ACCIONES_AUDITORIA, CATEGORIAS_AUDITORIA, RECURSOS_AUDITORIA, etiquetaDeAccion, etiquetaDeRecurso, categoriaDeAccion, type InfoAccion } from './catalogo.js';
import { codificarCursor, decodificarCursor } from './cursor.js';
import type { FiltroAuditoriaDto } from './consulta.dto.js';

export const TAMANO_POR_DEFECTO = 50;

/** Recursos de calificaciones que el coordinador no ve mientras siga pendiente su papel allí (D-335). */
export const RECURSOS_SOLO_ADMINISTRACION = ['plantilla_calificacion', 'plan_calificacion', 'ponderacion', 'cierre_calificacion'] as const;
const PREFIJOS_SOLO_ADMINISTRACION = ['calificaciones.', 'plantilla.', 'plan.', 'ponderacion.'];

/** Acciones de cierres, publicaciones, plantillas, planes y ponderaciones: no las ve el coordinador (D-335). */
export const ACCIONES_SOLO_ADMINISTRACION: string[] = Object.entries(ACCIONES_AUDITORIA as Record<string, InfoAccion>)
  .filter(([clave, info]) => info.categoria === 'cierres' || PREFIJOS_SOLO_ADMINISTRACION.some((p) => clave.startsWith(p)))
  .map(([clave]) => clave);

export interface EventoAuditoriaVista {
  id: string;
  fecha: FechaHoraVista;
  actor: { id: string; nombre: string; correo: string } | null;
  accion: string;
  accionEtiqueta: string;
  categoria: string;
  categoriaEtiqueta: string;
  recurso: string;
  recursoEtiqueta: string;
  recursoId: string | null;
  programa: { id: string; codigo: string | null; nombre: string | null } | null;
  motivo: string | null;
  /** Solo administración (D-337). */
  direccionIp?: string | null;
  agenteUsuario?: string | null;
}

export interface DetalleEventoAuditoriaVista extends EventoAuditoriaVista {
  valorAnterior: unknown;
  valorNuevo: unknown;
}

const SELECCION = {
  id: true,
  accion: true,
  recurso: true,
  recursoId: true,
  valorAnterior: true,
  valorNuevo: true,
  motivo: true,
  direccionIp: true,
  agenteUsuario: true,
  programaId: true,
  creadoEn: true,
  actor: { select: { id: true, nombres: true, apellidos: true, correo: true } },
} satisfies Prisma.AuditoriaSelect;

type Fila = Prisma.AuditoriaGetPayload<{ select: typeof SELECCION }>;

/**
 * Consulta de la auditoría (§16.1, §2.3). Solo lectura: no escribe nada, tampoco auditoría (D-338).
 * `alcance`: `undefined` = administración (todo); lista = programas activos del coordinador (D-326).
 */
@Injectable()
export class AuditoriaConsultaService {
  constructor(private readonly prisma: PrismaService) {}

  catalogo(alcance: string[] | undefined) {
    const restringido = alcance !== undefined;
    const acciones = Object.entries(ACCIONES_AUDITORIA as Record<string, InfoAccion>)
      .filter(([clave]) => !restringido || !ACCIONES_SOLO_ADMINISTRACION.includes(clave))
      .map(([clave, info]) => ({ clave, etiqueta: info.etiqueta, categoria: info.categoria }));
    const categoriasUsadas = new Set(Object.values(ACCIONES_AUDITORIA as Record<string, InfoAccion>).map((x) => x.categoria));
    // Para el coordinador, además, solo las categorías de las acciones que puede ver.
    if (restringido) for (const c of [...categoriasUsadas]) if (!acciones.some((x) => x.categoria === c)) categoriasUsadas.delete(c);
    return {
      // «alcance» explica al frontend qué ve la persona: administración es global aunque su rol activo sea otro.
      alcance: (restringido ? 'programas' : 'global') as 'global' | 'programas',
      // Solo se ofrecen categorías con alguna acción en el catálogo (hoy «otras» no tiene ninguna).
      categorias: Object.entries(CATEGORIAS_AUDITORIA)
        .filter(([clave]) => categoriasUsadas.has(clave as keyof typeof CATEGORIAS_AUDITORIA))
        .map(([clave, etiqueta]) => ({ clave, etiqueta })),
      acciones,
      recursos: Object.entries(RECURSOS_AUDITORIA)
        .filter(([clave]) => !restringido || !(RECURSOS_SOLO_ADMINISTRACION as readonly string[]).includes(clave))
        .map(([clave, info]) => ({ clave, etiqueta: info.etiqueta })),
    };
  }

  async listar(alcance: string[] | undefined, filtros: FiltroAuditoriaDto): Promise<{ eventos: EventoAuditoriaVista[]; siguiente: string | null }> {
    const tamano = filtros.tamano ?? TAMANO_POR_DEFECTO;
    const cursor = filtros.cursor ? decodificarCursor(filtros.cursor) : null;
    const condiciones = this.condiciones(alcance, filtros);
    if (condiciones === null) return { eventos: [], siguiente: null };
    if (cursor) {
      condiciones.push({ OR: [{ creadoEn: { lt: cursor.creadoEn } }, { creadoEn: cursor.creadoEn, id: { lt: cursor.id } }] });
    }
    const filas = await this.prisma.auditoria.findMany({
      where: { AND: condiciones },
      select: SELECCION,
      orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
      take: tamano + 1,
    });
    const pagina = filas.slice(0, tamano);
    const ultimo = pagina[pagina.length - 1];
    const siguiente = filas.length > tamano && ultimo ? codificarCursor(ultimo) : null;
    const programas = await this.programas(pagina);
    return { eventos: pagina.map((f) => this.vista(f, programas, alcance === undefined)), siguiente };
  }

  async detalle(alcance: string[] | undefined, id: string): Promise<DetalleEventoAuditoriaVista> {
    const condiciones = this.condiciones(alcance, {});
    const fila = condiciones === null ? null : await this.prisma.auditoria.findFirst({ where: { AND: [...condiciones, { id }] }, select: SELECCION });
    if (!fila) throw new NotFoundException({ error: 'no-encontrado', mensaje: 'No se encontró el evento.' });
    const programas = await this.programas([fila]);
    return { ...this.vista(fila, programas, alcance === undefined), valorAnterior: fila.valorAnterior ?? null, valorNuevo: fila.valorNuevo ?? null };
  }

  /** Condiciones del alcance y los filtros. `null` = el resultado es vacío seguro. */
  private condiciones(alcance: string[] | undefined, f: FiltroAuditoriaDto): Prisma.AuditoriaWhereInput[] | null {
    const c: Prisma.AuditoriaWhereInput[] = [];

    if (alcance !== undefined) {
      if (f.programaId && !alcance.includes(f.programaId)) return null;
      // Nunca filas sin programa (D-326) ni de calificaciones restringidas (D-335).
      c.push({ programaId: { in: alcance } });
      c.push({ recurso: { notIn: [...RECURSOS_SOLO_ADMINISTRACION] } });
      c.push({ accion: { notIn: ACCIONES_SOLO_ADMINISTRACION } });
    }
    if (f.programaId) c.push({ programaId: f.programaId });

    const desde = f.desde ? instanteEnZona(`${f.desde}T00:00`) : undefined;
    const hasta = f.hasta ? instanteEnZona(`${f.hasta}T00:00`) : undefined;
    if (desde === null) throw new BadRequestException({ error: 'fecha-invalida', mensaje: 'La fecha inicial no es válida.' });
    if (hasta === null) throw new BadRequestException({ error: 'fecha-invalida', mensaje: 'La fecha final no es válida.' });
    if (desde && hasta && desde.getTime() > hasta.getTime()) {
      throw new BadRequestException({ error: 'rango-invalido', mensaje: 'La fecha inicial no puede ser posterior a la final.' });
    }
    if (desde) c.push({ creadoEn: { gte: desde } });
    if (hasta) c.push({ creadoEn: { lt: finDelDiaEnZona(new Date(`${f.hasta}T00:00:00Z`)) } });

    if (f.categoria || f.accion) {
      const catalogadas = Object.keys(ACCIONES_AUDITORIA);
      if (f.categoria === 'otras') {
        // Acciones antiguas que ya no están en el catálogo (D-331): se agrupan en «otras».
        c.push({ accion: { notIn: catalogadas } });
        if (f.accion) c.push({ accion: f.accion });
      } else {
        let acciones = catalogadas;
        if (f.categoria) acciones = acciones.filter((k) => categoriaDeAccion(k) === f.categoria);
        if (f.accion) acciones = acciones.filter((k) => k === f.accion);
        c.push({ accion: { in: acciones } });
      }
    }
    if (f.recurso) c.push({ recurso: f.recurso });
    if (f.recursoId) c.push({ recursoId: f.recursoId });
    if (f.actor) c.push({ actor: { is: { correo: normalizarCorreo(f.actor) } } });
    if (f.origen === 'sistema') c.push({ actorId: null });
    if (f.origen === 'usuario') c.push({ actorId: { not: null } });
    return c;
  }

  private async programas(filas: Fila[]): Promise<Map<string, { codigo: string; nombre: string }>> {
    const ids = [...new Set(filas.map((f) => f.programaId).filter((x): x is string => x !== null))];
    if (!ids.length) return new Map();
    const programas = await this.prisma.programa.findMany({ where: { id: { in: ids } }, select: { id: true, codigo: true, nombre: true } });
    return new Map(programas.map((p) => [p.id, { codigo: p.codigo, nombre: p.nombre }]));
  }

  private vista(f: Fila, programas: Map<string, { codigo: string; nombre: string }>, administracion: boolean): EventoAuditoriaVista {
    const programa = f.programaId ? programas.get(f.programaId) : undefined;
    const categoria = categoriaDeAccion(f.accion);
    return {
      id: f.id,
      fecha: fechaHoraVista(f.creadoEn),
      actor: f.actor ? { id: f.actor.id, nombre: `${f.actor.nombres} ${f.actor.apellidos}`.trim(), correo: f.actor.correo } : null,
      accion: f.accion,
      accionEtiqueta: etiquetaDeAccion(f.accion),
      categoria,
      categoriaEtiqueta: CATEGORIAS_AUDITORIA[categoria],
      recurso: f.recurso,
      recursoEtiqueta: etiquetaDeRecurso(f.recurso),
      recursoId: f.recursoId,
      programa: f.programaId ? { id: f.programaId, codigo: programa?.codigo ?? null, nombre: programa?.nombre ?? null } : null,
      motivo: f.motivo,
      ...(administracion && { direccionIp: f.direccionIp, agenteUsuario: f.agenteUsuario }),
    };
  }
}
