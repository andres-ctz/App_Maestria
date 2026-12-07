import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CandidatosRetencion, type Alcance, type ArchivoCandidato, type Cliente } from './candidatos.service.js';
import { borrarContenidos, marcarArchivosEliminados } from './contenidos.js';
import {
  confirmacionValida,
  datosAnonimizados,
  impedimentosPedido,
  LIMITES_ANONIMIZACION,
  postulacionEnCurso,
  type Impedimento,
  type Plazos,
} from './reglas.js';

export interface Actor {
  id: string;
  direccionIp?: string | null;
}

/** Qué se borró al anonimizar. Son conteos: nunca los datos quitados (D-410). */
export interface Borrado {
  contactosEmergencia: number;
  sesiones: number;
  enlacesCuenta: number;
  preferencias: number;
  notificaciones: number;
  /** Archivos de postulaciones sin matrícula y de borradores descartados cuyo contenido se eliminó. */
  archivosEliminados: number;
  /** Postulaciones cuyos datos enviados se sustituyeron por `{"anonimizado": true}`. */
  postulacionesAnonimizadas: number;
}

export interface DiagnosticoAnonimizacion {
  usuario: { id: string; nombres: string; apellidos: string; correo: string; tipoIdentificacion: string; numeroIdentificacion: string; anonimizadoEn: FechaHoraVista | null };
  permitido: boolean;
  impedimentos: Impedimento[];
  /** Lo que se borraría ahora. */
  seBorrara: Borrado;
  /** Lo que se conserva siempre (D-411). */
  seConserva: { matriculas: number; entregas: number; comprobantes: number; documentosDeAdmision: number };
  /** Lo que la anonimización no alcanza (D-412). */
  limites: readonly string[];
}

export interface ResultadoAnonimizacion {
  usuario: { id: string; anonimizadoEn: FechaHoraVista };
  borrado: Borrado;
}

interface ContextoAplicar {
  origen: 'retencion' | 'pedido';
  ahora: Date;
  actor?: Actor;
  motivo?: string;
}

const noEncontrado = () => new NotFoundException({ error: 'no-encontrado', mensaje: 'La cuenta no existe.' });

/**
 * Anonimización de cuentas (D-405, D-411): la automática de la tarea de retención y la que el administrador hace por pedido. Las dos usan
 * `aplicar`, así el resultado es el mismo. La cuenta se bloquea (FOR UPDATE) y se vuelve a comprobar dentro de la transacción: ni una
 * postulación ni una matrícula nueva se cuelan a mitad de camino. El contenido de los archivos se borra después de confirmarla.
 */
@Injectable()
export class AnonimizacionService {
  private readonly logger = new Logger(AnonimizacionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
    private readonly candidatos: CandidatosRetencion,
  ) {}

  // ================================================================================ por pedido (D-411)

  /** Qué se haría y qué lo impide, sin modificar nada. */
  async diagnosticar(id: string, cliente: Cliente = this.prisma): Promise<DiagnosticoAnonimizacion> {
    const u = await cliente.usuario.findUnique({
      where: { id },
      select: {
        id: true,
        nombres: true,
        apellidos: true,
        correo: true,
        tipoIdentificacion: true,
        numeroIdentificacion: true,
        protegida: true,
        anonimizadoEn: true,
        roles: { select: { rol: true } },
        matriculas: { select: { estado: true } },
        postulaciones: { select: { estado: true, matricula: { select: { id: true } }, convocatoria: { select: { estado: true } }, ofertas: { where: { estado: 'pendiente' }, select: { id: true } } } },
      },
    });
    if (!u) throw noEncontrado();
    const impedimentos = impedimentosPedido({
      protegida: u.protegida,
      anonimizadoEn: u.anonimizadoEn,
      roles: u.roles.map((r) => r.rol),
      matriculasVigentes: u.matriculas.filter((m) => m.estado === 'vigente').length,
      postulacionesEnCurso: u.postulaciones.filter((p) =>
        postulacionEnCurso({ estado: p.estado, tieneMatricula: p.matricula !== null, ofertaPendiente: p.ofertas.length > 0, convocatoriaEstado: p.convocatoria.estado }),
      ).length,
    });
    // En serie: dentro de una transacción comparten una sola conexión.
    const contactos = await cliente.contactoEmergencia.count({ where: { usuarioId: id } });
    const sesiones = await cliente.sesion.count({ where: { usuarioId: id } });
    const enlaces = await cliente.tokenCuenta.count({ where: { usuarioId: id } });
    const preferencias = await cliente.preferenciaNotificacion.count({ where: { usuarioId: id } });
    const notificaciones = await cliente.notificacion.count({ where: { usuarioId: id } });
    const sinMatricula = await cliente.archivo.count({ where: { estado: { not: 'eliminado' }, usos: { some: { documento: { postulacion: { postulanteId: id, matricula: { is: null } } } } } } });
    const conMatricula = await cliente.archivo.count({ where: { estado: { not: 'eliminado' }, usos: { some: { documento: { postulacion: { postulanteId: id, matricula: { isNot: null } } } } } } });
    const sueltos = await this.candidatos.archivosSueltos(new Date(), null, [id], { sinPlazo: true, cliente });
    const entregas = await cliente.intentoEntrega.count({ where: { enviadoPorId: id } });
    const postulacionesConDatos = await cliente.postulacion.count({ where: { postulanteId: id, datosEnviados: { not: Prisma.DbNull } } });
    return {
      usuario: {
        id: u.id,
        nombres: u.nombres,
        apellidos: u.apellidos,
        correo: u.correo,
        tipoIdentificacion: u.tipoIdentificacion,
        numeroIdentificacion: u.numeroIdentificacion,
        anonimizadoEn: u.anonimizadoEn ? fechaHoraVista(u.anonimizadoEn) : null,
      },
      permitido: impedimentos.length === 0,
      impedimentos,
      seBorrara: {
        contactosEmergencia: contactos,
        sesiones,
        enlacesCuenta: enlaces,
        preferencias,
        notificaciones,
        archivosEliminados: sinMatricula + sueltos.length,
        postulacionesAnonimizadas: postulacionesConDatos,
      },
      seConserva: { matriculas: u.matriculas.length, entregas, comprobantes: u.matriculas.length, documentosDeAdmision: conMatricula },
      limites: LIMITES_ANONIMIZACION,
    };
  }

  /** Anonimiza a pedido de la persona (D-411): motivo, confirmación con la identificación y las negativas de `impedimentosPedido`. */
  async anonimizarPorPedido(actor: Actor, id: string, dto: { motivo: string; confirmacion: string }): Promise<ResultadoAnonimizacion> {
    const exigir = (d: DiagnosticoAnonimizacion) => {
      if (d.impedimentos.length) {
        const [primero] = d.impedimentos;
        throw new ConflictException({ error: primero!.codigo, mensaje: primero!.mensaje, impedimentos: d.impedimentos });
      }
      if (!confirmacionValida(dto.confirmacion, d.usuario.numeroIdentificacion)) {
        throw new BadRequestException({ error: 'confirmacion-incorrecta', mensaje: 'Escribe la identificación de la persona tal como aparece para confirmar.' });
      }
    };
    exigir(await this.diagnosticar(id));
    const ahora = new Date();
    const { borrado, claves } = await this.prisma.$transaction(
      async (tx) => {
        await this.bloquear(tx, id);
        exigir(await this.diagnosticar(id, tx));
        return this.aplicar(tx, id, { origen: 'pedido', ahora, actor, motivo: dto.motivo.trim() });
      },
      { timeout: 60_000 },
    );
    await borrarContenidos(this.archivos, claves, this.logger);
    return { usuario: { id, anonimizadoEn: fechaHoraVista(ahora) }, borrado };
  }

  // ================================================================================ automática (D-405)

  /**
   * Anonimiza una cuenta de las que `usuariosAnonimizables` devolvió, volviendo a comprobarla dentro de la transacción. Devuelve `null` si
   * ya no cumple (otra instancia, una postulación nueva…). `contenidosPendientes` son las claves cuyo contenido no se pudo borrar.
   */
  async anonimizarAutomatica(id: string, plazos: Plazos, ahora: Date, alcance?: Alcance): Promise<{ borrado: Borrado; contenidosPendientes: string[] } | null> {
    const hecho = await this.prisma.$transaction(
      async (tx) => {
        await this.bloquear(tx, id);
        const sigue = await this.candidatos.usuariosAnonimizables(ahora, plazos, alcance, { ids: [id], cliente: tx });
        if (!sigue.length) return null;
        return this.aplicar(tx, id, { origen: 'retencion', ahora });
      },
      { timeout: 60_000 },
    );
    if (!hecho) return null;
    return { borrado: hecho.borrado, contenidosPendientes: await borrarContenidos(this.archivos, hecho.claves, this.logger) };
  }

  // ================================================================================ común

  /** La cuenta y sus postulaciones, en este orden: coincide con el FOR SHARE de quien crea una postulación y con las claves foráneas de una matrícula. */
  private async bloquear(tx: Cliente, id: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${id} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM postulaciones WHERE postulante_id = ${id} ORDER BY id FOR UPDATE`;
  }

  /** Aplica la anonimización dentro de la transacción. Los documentos de postulaciones con matrícula se conservan (D-411). */
  private async aplicar(tx: Cliente, id: string, ctx: ContextoAplicar): Promise<{ borrado: Borrado; claves: string[] }> {
    const postulaciones = await tx.postulacion.findMany({
      where: { postulanteId: id },
      select: {
        id: true,
        matricula: { select: { id: true } },
        convocatoria: { select: { programaId: true } },
        documentos: { select: { archivos: { where: { archivo: { estado: { not: 'eliminado' } } }, select: { archivo: { select: { id: true, claveAlmacenamiento: true, formato: true } } } } } },
      },
    });
    const claves: string[] = [];
    let archivosEliminados = 0;
    for (const p of postulaciones) {
      if (p.matricula) continue;
      const archivos: ArchivoCandidato[] = p.documentos.flatMap((d) => d.archivos.map((a) => a.archivo));
      if (!archivos.length) continue;
      archivosEliminados += await marcarArchivosEliminados(tx, archivos, ctx.ahora);
      claves.push(...archivos.map((a) => a.claveAlmacenamiento));
      await this.auditoria.registrar(
        {
          actorId: ctx.actor?.id ?? null,
          accion: 'postulacion.documentos_eliminados_retencion',
          recurso: 'postulacion',
          recursoId: p.id,
          programaId: p.convocatoria.programaId,
          valorNuevo: { origen: ctx.origen === 'pedido' ? 'anonimizacion_por_pedido' : 'anonimizacion_automatica', archivos: archivos.length },
          direccionIp: ctx.actor?.direccionIp,
        },
        tx,
      );
    }
    const sueltos = await this.candidatos.archivosSueltos(ctx.ahora, null, [id], { sinPlazo: true, cliente: tx });
    if (sueltos.length) {
      archivosEliminados += await marcarArchivosEliminados(tx, sueltos, ctx.ahora);
      claves.push(...sueltos.map((a) => a.claveAlmacenamiento));
    }
    const postulacionesAnonimizadas = await tx.$executeRaw`UPDATE postulaciones SET datos_enviados = '{"anonimizado": true}'::jsonb WHERE postulante_id = ${id} AND datos_enviados IS NOT NULL`;

    const contactosEmergencia = (await tx.contactoEmergencia.deleteMany({ where: { usuarioId: id } })).count;
    const sesiones = (await tx.sesion.deleteMany({ where: { usuarioId: id } })).count;
    const enlacesCuenta = (await tx.tokenCuenta.deleteMany({ where: { usuarioId: id } })).count;
    const preferencias = (await tx.preferenciaNotificacion.deleteMany({ where: { usuarioId: id } })).count;
    await tx.envioNotificacion.deleteMany({ where: { notificacion: { usuarioId: id } } });
    const notificaciones = (await tx.notificacion.deleteMany({ where: { usuarioId: id } })).count;
    await tx.usuario.update({ where: { id }, data: { ...datosAnonimizados(id), anonimizadoEn: ctx.ahora } });

    const borrado: Borrado = { contactosEmergencia, sesiones, enlacesCuenta, preferencias, notificaciones, archivosEliminados, postulacionesAnonimizadas };
    await this.auditoria.registrar(
      { actorId: ctx.actor?.id ?? null, accion: 'usuario.anonimizado', recurso: 'usuario', recursoId: id, valorNuevo: { origen: ctx.origen, ...borrado }, motivo: ctx.motivo ?? null, direccionIp: ctx.actor?.direccionIp },
      tx,
    );
    return { borrado, claves };
  }
}
