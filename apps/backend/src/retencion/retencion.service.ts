import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CandidatosRetencion, type Alcance, type ResumenRetencion } from './candidatos.service.js';
import type { ActualizarRetencionDto } from './dto.js';
import { RANGOS, SUGERIDOS, validarPlazos, type ClavePlazo, type Plazos } from './reglas.js';

const ID = 'retencion';

export interface Actor {
  id: string;
  direccionIp?: string | null;
}

/** Conteos de una ejecución. Las claves evitan palabras que la auditoría oculta (token, hash…). */
export interface ConteosEjecucion {
  /** Postulaciones a las que se les borraron documentos. */
  postulaciones: number;
  archivosEliminados: number;
  archivosSueltos: number;
  usuariosAnonimizados: number;
  sesiones: number;
  enlacesCuenta: number;
  envios: number;
  notificaciones: number;
  eventos: number;
}

export type ResultadoEjecucion = 'completa' | 'parcial' | 'interrumpida' | 'con_errores';

/** Lo que se guarda en `ultima_ejecucion` (fechas en ISO). */
export interface EjecucionGuardada {
  iniciadaEn: string;
  terminadaEn: string;
  resultado: ResultadoEjecucion;
  conteos: ConteosEjecucion;
  errores: string[];
}

export interface RetencionVista {
  version: number;
  aplicar: boolean;
  plazos: Plazos;
  rangos: typeof RANGOS;
  sugeridos: Plazos;
  /** El expediente (matrículas, notas, entregas, comprobantes) es permanente y no se configura (D-401). */
  expedientePermanente: true;
  /** La auditoría guarda su plazo pero no se purga en esta versión (D-409). */
  auditoriaPurgable: false;
  /** Día local (DD/MM/AAAA) en que la tarea se ejecutó por última vez. */
  ultimoDiaEjecutado: string | null;
  ultimaEjecucion: { iniciadaEn: FechaHoraVista; terminadaEn: FechaHoraVista; resultado: ResultadoEjecucion; conteos: ConteosEjecucion; errores: string[] } | null;
  actualizadoEn: FechaHoraVista;
  actualizadoPor: { nombre: string } | null;
}

export interface Previsualizacion extends ResumenRetencion {
  calculadaEn: FechaHoraVista;
  aplicar: boolean;
  plazos: Plazos;
  auditoria: { plazoAnios: number | null; purgable: false };
}

type Fila = Prisma.ConfiguracionRetencionGetPayload<{ include: { actualizadoPor: { select: { nombres: true; apellidos: true } } } }>;

const INCLUIR = { actualizadoPor: { select: { nombres: true, apellidos: true } } } as const;

/** DD/MM/AAAA de una fecha de calendario (`@db.Date`, medianoche UTC). */
const textoDia = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

const obsoleta = () => new ConflictException({ error: 'version-obsoleta', mensaje: 'Otro administrador cambió la configuración. Recarga para ver la versión actual.' });

export function plazosDe(f: Pick<Fila, 'documentosAnios' | 'anonimizacionAnios' | 'auditoriaAnios' | 'sesionesDias' | 'notificacionesMeses'>): Plazos {
  return { documentosAnios: f.documentosAnios, anonimizacionAnios: f.anonimizacionAnios, auditoriaAnios: f.auditoriaAnios, sesionesDias: f.sesionesDias, notificacionesMeses: f.notificacionesMeses };
}

/**
 * Configuración de la retención (D-400, D-401): fila única con versión, solo para el administrador. Nace apagada y sin plazos: instalar
 * esto no borra nada. Cada cambio queda en la auditoría con solo lo modificado.
 */
@Injectable()
export class RetencionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly candidatos: CandidatosRetencion,
  ) {}

  /** Sin caché: es una lectura por clave primaria y así vale con varias instancias. */
  async fila(): Promise<Fila> {
    return this.prisma.configuracionRetencion.findUniqueOrThrow({ where: { id: ID }, include: INCLUIR });
  }

  async ver(): Promise<RetencionVista> {
    return this.vista(await this.fila());
  }

  vista(f: Fila): RetencionVista {
    const ultima = f.ultimaEjecucion as EjecucionGuardada | null;
    return {
      version: f.version,
      aplicar: f.aplicar,
      plazos: plazosDe(f),
      rangos: RANGOS,
      sugeridos: SUGERIDOS,
      expedientePermanente: true,
      auditoriaPurgable: false,
      ultimoDiaEjecutado: f.ultimoDiaEjecutado ? textoDia(f.ultimoDiaEjecutado) : null,
      ultimaEjecucion: ultima
        ? { iniciadaEn: fechaHoraVista(new Date(ultima.iniciadaEn)), terminadaEn: fechaHoraVista(new Date(ultima.terminadaEn)), resultado: ultima.resultado, conteos: ultima.conteos, errores: ultima.errores }
        : null,
      actualizadoEn: fechaHoraVista(f.actualizadoEn),
      actualizadoPor: f.actualizadoPor ? { nombre: `${f.actualizadoPor.nombres} ${f.actualizadoPor.apellidos}` } : null,
    };
  }

  /** Reemplazo completo. Sin cambios: 200 sin nueva versión ni evento. Una versión obsoleta es 409. */
  async actualizar(actor: Actor, dto: ActualizarRetencionDto): Promise<RetencionVista> {
    const nuevos: Plazos = {
      documentosAnios: dto.documentosAnios ?? null,
      anonimizacionAnios: dto.anonimizacionAnios ?? null,
      auditoriaAnios: dto.auditoriaAnios ?? null,
      sesionesDias: dto.sesionesDias ?? null,
      notificacionesMeses: dto.notificacionesMeses ?? null,
    };
    const errores = validarPlazos(nuevos);
    if (errores.length) throw new BadRequestException({ error: 'plazos-invalidos', mensaje: errores.join(' '), errores });

    const actual = await this.fila();
    if (actual.version !== dto.version) throw obsoleta();
    const anteriores = plazosDe(actual);
    const anterior: Record<string, number | boolean | null> = {};
    const nuevo: Record<string, number | boolean | null> = {};
    if (dto.aplicar !== actual.aplicar) {
      anterior.aplicar = actual.aplicar;
      nuevo.aplicar = dto.aplicar;
    }
    for (const clave of Object.keys(RANGOS) as ClavePlazo[]) {
      if (nuevos[clave] !== anteriores[clave]) {
        anterior[clave] = anteriores[clave];
        nuevo[clave] = nuevos[clave];
      }
    }
    if (!Object.keys(nuevo).length) return this.vista(actual);

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.configuracionRetencion.updateMany({
        where: { id: ID, version: dto.version },
        data: { ...nuevos, aplicar: dto.aplicar, version: { increment: 1 }, actualizadoPorId: actor.id, actualizadoEn: new Date() },
      });
      if (count === 0) throw obsoleta();
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'retencion.configuracion_actualizada', recurso: 'configuracion_retencion', recursoId: ID, valorAnterior: anterior, valorNuevo: nuevo, direccionIp: actor.direccionIp },
        tx,
      );
    });
    return this.ver();
  }

  /** D-413: cuántos registros se borrarían o anonimizarían hoy con los plazos guardados, sin tocar nada. Funciona aunque «aplicar» esté apagado. */
  async previsualizar(ahora: Date = new Date(), alcance?: Alcance): Promise<Previsualizacion> {
    const f = await this.fila();
    const plazos = plazosDe(f);
    return { calculadaEn: fechaHoraVista(ahora), aplicar: f.aplicar, plazos, ...(await this.candidatos.resumen(ahora, plazos, alcance)), auditoria: { plazoAnios: plazos.auditoriaAnios, purgable: false } };
  }
}
