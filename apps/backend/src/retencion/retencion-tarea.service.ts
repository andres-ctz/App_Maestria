import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AnonimizacionService } from './anonimizacion.service.js';
import { CandidatosRetencion, type Alcance } from './candidatos.service.js';
import { borrarContenidos, marcarArchivosEliminados } from './contenidos.js';
import { plazosDe, RetencionService, type ConteosEjecucion, type EjecucionGuardada, type ResultadoEjecucion } from './retencion.service.js';
import { debeEjecutarse, DIAS_REINTENTO_CONTENIDO, LOTE, restarDias, TOPE_POR_EJECUCION, type ClavePlazo, type Plazos } from './reglas.js';

/** Cada cuánto mira el temporizador si toca ejecutar (la tarea corre una vez al día desde las 03:00 locales). */
const INTERVALO_MS = 3_600_000;
const MAX_ERRORES_GUARDADOS = 10;

export interface OpcionesEjecucion {
  /** Solo las pruebas: acota la tarea a datos propios para no tocar los de demostración ni los del seed. */
  alcance?: Alcance;
  /** Filas por transacción (por defecto 200, D-406). */
  lote?: number;
  /** Máximo de filas por tipo en esta ejecución (por defecto 5000). */
  tope?: number;
}

interface Contexto {
  ahora: Date;
  alcance?: Alcance;
  lote: number;
  tope: number;
  conteos: ConteosEjecucion;
  errores: string[];
  interrumpida: boolean;
  parcial: boolean;
}

const conteosVacios = (): ConteosEjecucion => ({ postulaciones: 0, archivosEliminados: 0, archivosSueltos: 0, usuariosAnonimizados: 0, sesiones: 0, enlacesCuenta: 0, envios: 0, notificaciones: 0, eventos: 0 });

function trozos<T>(lista: T[], tamano: number): T[][] {
  const salida: T[][] = [];
  for (let i = 0; i < lista.length; i += tamano) salida.push(lista.slice(i, i + tamano));
  return salida;
}

/**
 * Tarea diaria de retención (D-394, D-406). Desde las 03:00 de la zona institucional y una sola vez por día local: una instancia reclama el
 * día con una actualización atómica. Trabaja por lotes, vuelve a leer la configuración antes de cada uno (si se apaga, se detiene) y no
 * toca nada mientras `aplicar` esté apagado. No hay temporizador con NODE_ENV=test.
 */
@Injectable()
export class RetencionTareaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RetencionTareaService.name);
  private temporizador?: NodeJS.Timeout;
  /** Evita solapar pasadas del temporizador si una tarda más que el intervalo. */
  private enMarcha = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
    private readonly candidatos: CandidatosRetencion,
    private readonly anonimizacion: AnonimizacionService,
    private readonly configuracion: RetencionService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = async () => {
      if (this.enMarcha) return;
      this.enMarcha = true;
      try {
        await this.ejecutarSiCorresponde();
      } catch (error) {
        this.logger.error('No se pudo ejecutar la retención de datos', error);
      } finally {
        this.enMarcha = false;
      }
    };
    void ejecutar();
    this.temporizador = setInterval(ejecutar, INTERVALO_MS);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /** Ejecuta si está activada, ya son las 03:00 locales y nadie reclamó el día. Devuelve `null` si no tocaba. */
  async ejecutarSiCorresponde(ahora: Date = new Date(), opciones: OpcionesEjecucion = {}): Promise<EjecucionGuardada | null> {
    const fila = await this.configuracion.fila();
    if (!fila.aplicar) return null;
    const ultimo = fila.ultimoDiaEjecutado ? fila.ultimoDiaEjecutado.toISOString().slice(0, 10) : null;
    const { ejecutar, dia } = debeEjecutarse(ahora, ultimo);
    if (!ejecutar) return null;
    if (!(await this.reclamarDia(dia))) return null;
    return this.ejecutar(ahora, opciones);
  }

  /**
   * Reclamo atómico del día (D-406): solo una instancia consigue marcarlo, y solo con la retención activada. Devuelve si lo consiguió.
   */
  async reclamarDia(dia: string): Promise<boolean> {
    const filas = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE configuracion_retencion SET ultimo_dia_ejecutado = ${dia}::date
      WHERE id = 'retencion' AND aplicar = true AND (ultimo_dia_ejecutado IS NULL OR ultimo_dia_ejecutado < ${dia}::date)
      RETURNING id`;
    return filas.length === 1;
  }

  /** Aplica los plazos ahora, sin comprobar la hora ni reclamar el día (lo hace `ejecutarSiCorresponde`). Con `aplicar` apagado no hace nada. */
  async ejecutar(ahora: Date = new Date(), opciones: OpcionesEjecucion = {}): Promise<EjecucionGuardada> {
    const iniciada = new Date();
    const ctx: Contexto = { ahora, alcance: opciones.alcance, lote: opciones.lote ?? LOTE, tope: opciones.tope ?? TOPE_POR_EJECUCION, conteos: conteosVacios(), errores: [], interrumpida: false, parcial: false };
    if (!(await this.configuracion.fila()).aplicar) {
      return { iniciadaEn: iniciada.toISOString(), terminadaEn: new Date().toISOString(), resultado: 'interrumpida', conteos: ctx.conteos, errores: [] };
    }
    const pasos: [string, (c: Contexto) => Promise<void>][] = [
      ['reintento de contenidos', (c) => this.reintentarContenidos(c)],
      ['documentos de postulaciones', (c) => this.eliminarDocumentos(c)],
      ['archivos de borradores descartados', (c) => this.eliminarArchivosSueltos(c)],
      ['anonimización', (c) => this.anonimizar(c)],
      ['sesiones', (c) => this.purgarSesiones(c)],
      ['enlaces de cuenta', (c) => this.purgarEnlacesCuenta(c)],
      ['notificaciones', (c) => this.purgarNotificaciones(c)],
    ];
    for (const [nombre, paso] of pasos) {
      if (ctx.interrumpida) break;
      try {
        await paso(ctx);
      } catch (error) {
        this.logger.error(`Retención: falló «${nombre}»`, error);
        ctx.errores.push(`${nombre}: ${error instanceof Error ? error.message.slice(0, 200) : 'error desconocido'}`);
      }
    }
    const resultado: ResultadoEjecucion = ctx.errores.length ? 'con_errores' : ctx.interrumpida ? 'interrumpida' : ctx.parcial ? 'parcial' : 'completa';
    const guardada: EjecucionGuardada = { iniciadaEn: iniciada.toISOString(), terminadaEn: new Date().toISOString(), resultado, conteos: ctx.conteos, errores: ctx.errores.slice(0, MAX_ERRORES_GUARDADOS) };
    await this.prisma.configuracionRetencion.update({ where: { id: 'retencion' }, data: { ultimaEjecucion: guardada as unknown as Prisma.InputJsonValue } });
    if (Object.values(ctx.conteos).some((n) => n > 0) || ctx.errores.length) {
      await this.auditoria.registrar({
        actorId: null,
        accion: 'retencion.ejecutada',
        recurso: 'configuracion_retencion',
        recursoId: 'retencion',
        valorNuevo: { resultado, ...ctx.conteos, errores: ctx.errores.length },
      });
    }
    return guardada;
  }

  // ================================================================================ pasos

  /** Plazos vigentes ahora, o `null` si se apagó la retención o se quitó el plazo (el paso se detiene). */
  private async vigente(ctx: Contexto, clave: ClavePlazo): Promise<Plazos | null> {
    const fila = await this.configuracion.fila();
    if (!fila.aplicar) {
      ctx.interrumpida = true;
      return null;
    }
    const plazos = plazosDe(fila);
    return plazos[clave] === null ? null : plazos;
  }

  /** Contenidos que no se pudieron borrar en una ejecución anterior (la fila ya es `eliminado`, D-404). */
  private async reintentarContenidos(ctx: Contexto): Promise<void> {
    const filas = await this.prisma.archivo.findMany({
      where: { estado: 'eliminado', eliminadoEn: { gte: restarDias(ctx.ahora, DIAS_REINTENTO_CONTENIDO) }, ...(ctx.alcance ? { subidoPorId: { in: ctx.alcance.usuarioIds } } : {}) },
      select: { claveAlmacenamiento: true },
      orderBy: { id: 'asc' },
      take: ctx.tope,
    });
    const pendientes: string[] = [];
    for (const f of filas) if (await this.archivos.existeContenido(f.claveAlmacenamiento)) pendientes.push(f.claveAlmacenamiento);
    if (!pendientes.length) return;
    const fallidas = await borrarContenidos(this.archivos, pendientes, this.logger);
    if (fallidas.length) ctx.errores.push(`No se pudo borrar el contenido de ${fallidas.length} archivos; se reintentará.`);
  }

  private async eliminarDocumentos(ctx: Contexto): Promise<void> {
    const inicial = await this.vigente(ctx, 'documentosAnios');
    if (!inicial) return;
    const candidatas = await this.candidatos.postulacionesConDocumentos(ctx.ahora, inicial, ctx.alcance, { tope: ctx.tope });
    if (candidatas.length >= ctx.tope) ctx.parcial = true;
    for (const lote of trozos(candidatas.map((c) => c.id), ctx.lote)) {
      const plazos = await this.vigente(ctx, 'documentosAnios');
      if (!plazos) return;
      const claves: string[] = [];
      const { postulaciones, archivos } = await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM postulaciones WHERE id IN (${Prisma.join(lote)}) ORDER BY id FOR UPDATE`;
          // Se vuelve a decidir con la fila bloqueada: una matrícula o un cambio de estado entre la lectura y el bloqueo la excluye.
          const vigentes = await this.candidatos.postulacionesConDocumentos(ctx.ahora, plazos, ctx.alcance, { ids: lote, cliente: tx });
          let n = 0;
          for (const p of vigentes) {
            n += await marcarArchivosEliminados(tx, p.archivos, ctx.ahora);
            claves.push(...p.archivos.map((a) => a.claveAlmacenamiento));
            await this.auditoria.registrar(
              {
                actorId: null,
                accion: 'postulacion.documentos_eliminados_retencion',
                recurso: 'postulacion',
                recursoId: p.id,
                programaId: p.programaId,
                valorNuevo: { origen: 'plazo', plazoAnios: plazos.documentosAnios, archivos: p.archivos.length },
              },
              tx,
            );
          }
          return { postulaciones: vigentes.length, archivos: n };
        },
        { timeout: 60_000 },
      );
      ctx.conteos.postulaciones += postulaciones;
      ctx.conteos.archivosEliminados += archivos;
      const fallidas = await borrarContenidos(this.archivos, claves, this.logger);
      if (fallidas.length) ctx.errores.push(`No se pudo borrar el contenido de ${fallidas.length} archivos; se reintentará.`);
    }
  }

  private async eliminarArchivosSueltos(ctx: Contexto): Promise<void> {
    const inicial = await this.vigente(ctx, 'documentosAnios');
    if (!inicial) return;
    const sueltos = await this.candidatos.archivosSueltos(ctx.ahora, inicial, ctx.alcance?.usuarioIds, { tope: ctx.tope });
    if (sueltos.length >= ctx.tope) ctx.parcial = true;
    for (const lote of trozos(sueltos.map((s) => s.id), ctx.lote)) {
      const plazos = await this.vigente(ctx, 'documentosAnios');
      if (!plazos) return;
      const claves: string[] = [];
      const n = await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM archivos WHERE id IN (${Prisma.join(lote)}) ORDER BY id FOR UPDATE`;
          const vigentes = await this.candidatos.archivosSueltos(ctx.ahora, plazos, ctx.alcance?.usuarioIds, { ids: lote, cliente: tx });
          if (!vigentes.length) return 0;
          const cambiados = await marcarArchivosEliminados(tx, vigentes, ctx.ahora);
          claves.push(...vigentes.map((a) => a.claveAlmacenamiento));
          await this.auditoria.registrar(
            {
              actorId: null,
              accion: 'postulacion.documentos_eliminados_retencion',
              recurso: 'archivo',
              valorNuevo: { origen: 'borradores_descartados', plazoAnios: plazos.documentosAnios, archivos: vigentes.length, archivoIds: vigentes.map((a) => a.id) },
            },
            tx,
          );
          return cambiados;
        },
        { timeout: 60_000 },
      );
      ctx.conteos.archivosSueltos += n;
      const fallidas = await borrarContenidos(this.archivos, claves, this.logger);
      if (fallidas.length) ctx.errores.push(`No se pudo borrar el contenido de ${fallidas.length} archivos; se reintentará.`);
    }
  }

  private async anonimizar(ctx: Contexto): Promise<void> {
    const inicial = await this.vigente(ctx, 'anonimizacionAnios');
    if (!inicial) return;
    const ids = await this.candidatos.usuariosAnonimizables(ctx.ahora, inicial, ctx.alcance, { tope: ctx.tope });
    if (ids.length >= ctx.tope) ctx.parcial = true;
    for (const id of ids) {
      const plazos = await this.vigente(ctx, 'anonimizacionAnios');
      if (!plazos) return;
      try {
        const r = await this.anonimizacion.anonimizarAutomatica(id, plazos, ctx.ahora, ctx.alcance);
        if (!r) continue;
        ctx.conteos.usuariosAnonimizados += 1;
        ctx.conteos.archivosEliminados += r.borrado.archivosEliminados;
        if (r.contenidosPendientes.length) ctx.errores.push(`No se pudo borrar el contenido de ${r.contenidosPendientes.length} archivos; se reintentará.`);
      } catch (error) {
        // Una cuenta que falla no detiene a las demás.
        this.logger.error(`Retención: no se pudo anonimizar la cuenta ${id}`, error);
        ctx.errores.push(`anonimización de la cuenta ${id}: ${error instanceof Error ? error.message.slice(0, 200) : 'error desconocido'}`);
      }
    }
  }

  private async purgarSesiones(ctx: Contexto): Promise<void> {
    ctx.conteos.sesiones += await this.purgarPorLotes(
      ctx,
      'sesionesDias',
      async (plazos, take) => {
        const donde = this.candidatos.dondeSesiones(ctx.ahora, plazos, ctx.alcance)!;
        return (await this.prisma.sesion.findMany({ where: donde, select: { id: true }, take })).map((f) => f.id);
      },
      async (plazos, ids) => (await this.prisma.sesion.deleteMany({ where: { AND: [{ id: { in: ids } }, this.candidatos.dondeSesiones(ctx.ahora, plazos, ctx.alcance)!] } })).count,
    );
  }

  private async purgarEnlacesCuenta(ctx: Contexto): Promise<void> {
    ctx.conteos.enlacesCuenta += await this.purgarPorLotes(
      ctx,
      'sesionesDias',
      async (plazos, take) => {
        const donde = this.candidatos.dondeEnlacesCuenta(ctx.ahora, plazos, ctx.alcance)!;
        return (await this.prisma.tokenCuenta.findMany({ where: donde, select: { id: true }, take })).map((f) => f.id);
      },
      async (plazos, ids) => (await this.prisma.tokenCuenta.deleteMany({ where: { AND: [{ id: { in: ids } }, this.candidatos.dondeEnlacesCuenta(ctx.ahora, plazos, ctx.alcance)!] } })).count,
    );
  }

  /** Orden de D-408: envíos → notificaciones → eventos ya procesados sin notificaciones. */
  private async purgarNotificaciones(ctx: Contexto): Promise<void> {
    const donde = (plazos: Plazos) => this.candidatos.dondeNotificaciones(ctx.ahora, plazos, ctx.alcance)!;
    ctx.conteos.envios += await this.purgarPorLotes(
      ctx,
      'notificacionesMeses',
      async (plazos, take) => (await this.prisma.envioNotificacion.findMany({ where: donde(plazos).envios, select: { id: true }, take })).map((f) => f.id),
      async (plazos, ids) => (await this.prisma.envioNotificacion.deleteMany({ where: { AND: [{ id: { in: ids } }, donde(plazos).envios] } })).count,
    );
    ctx.conteos.notificaciones += await this.purgarPorLotes(
      ctx,
      'notificacionesMeses',
      async (plazos, take) => (await this.prisma.notificacion.findMany({ where: donde(plazos).notificaciones, select: { id: true }, take })).map((f) => f.id),
      async (plazos, ids) => (await this.prisma.notificacion.deleteMany({ where: { AND: [{ id: { in: ids } }, donde(plazos).notificaciones] } })).count,
    );
    ctx.conteos.eventos += await this.purgarPorLotes(
      ctx,
      'notificacionesMeses',
      async (plazos, take) => (await this.prisma.eventoNotificacion.findMany({ where: donde(plazos).eventos, select: { id: true }, take })).map((f) => f.id),
      // Un evento al que todavía le queda una notificación (que esta ejecución no pudo borrar) se deja para la siguiente.
      async (plazos, ids) => (await this.prisma.eventoNotificacion.deleteMany({ where: { AND: [{ id: { in: ids } }, donde(plazos).eventos, { notificaciones: { none: {} } }] } })).count,
    );
  }

  /**
   * Borra por lotes mientras haya candidatos, el plazo siga fijado y la retención activada (se lee antes de cada lote). Se detiene al
   * llegar al tope por ejecución (queda `parcial`) o si un lote no borra nada, para no girar en vano.
   */
  private async purgarPorLotes(
    ctx: Contexto,
    clave: ClavePlazo,
    buscar: (plazos: Plazos, take: number) => Promise<string[]>,
    borrar: (plazos: Plazos, ids: string[]) => Promise<number>,
  ): Promise<number> {
    let total = 0;
    while (total < ctx.tope) {
      const plazos = await this.vigente(ctx, clave);
      if (!plazos) return total;
      const ids = await buscar(plazos, Math.min(ctx.lote, ctx.tope - total));
      if (!ids.length) return total;
      const borradas = await borrar(plazos, ids);
      total += borradas;
      if (borradas === 0) return total;
    }
    ctx.parcial = true;
    return total;
  }
}
