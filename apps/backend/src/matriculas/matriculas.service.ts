import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Readable } from 'node:stream';
import { bloquearConvocatoria } from '../admisiones/cupos.js';
import { ArchivosService, type ArchivoPreparado } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { cerrarPertenenciasDeMatricula } from '../grupos/pertenencias.js';
import { Prisma, type EstadoConvocatoria, type EstadoMatricula } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta } from '../institucional/comun.js';
import { InstitucionService } from '../institucion/institucion.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { codigoValido, formatearCodigo, formatoFecha, generarComprobante, normalizarCodigo, nuevoCodigo } from './comprobante.js';
import { zonaInstitucional } from '../comun/zona-horaria.js';

type Cliente = Prisma.TransactionClient;

/** Tiempo máximo de las transacciones que bloquean la convocatoria (los bloqueos esperan en cola). */
const OPCIONES_TX = { timeout: 10_000 };

/** D-072: solo se registra una matrícula con la convocatoria en Preparación o En curso. */
const ESTADOS_REGISTRO: EstadoConvocatoria[] = ['preparacion', 'en_curso'];

export interface PersonaVista {
  nombres: string;
  apellidos: string;
  correo: string;
  identificacion: string;
}

export interface HistorialMatriculaVista {
  id: string;
  estadoAnterior: EstadoMatricula | null;
  estadoNuevo: EstadoMatricula;
  motivo: string | null;
  creadoEn: string;
  /** Nulo en los cambios automáticos (cierre de la convocatoria). */
  actor: string | null;
}

export interface MatriculaVista {
  id: string;
  /** En grupos de cuatro, como aparece en el comprobante. */
  codigo: string;
  estado: EstadoMatricula;
  postulacionId: string;
  matriculadaEn: string;
  retiradaEn: string | null;
  motivoRetiro: string | null;
  finalizadaEn: string | null;
  convocatoria: { id: string; nombre: string; estado: EstadoConvocatoria };
  programa: { id: string; codigo: string; nombre: string };
  estudiante: PersonaVista;
  responsable: string;
  retiradaPor: string | null;
}

export interface MiMatriculaVista {
  id: string;
  codigo: string;
  estado: EstadoMatricula;
  matriculadaEn: string;
  retiradaEn: string | null;
  finalizadaEn: string | null;
  convocatoria: { id: string; nombre: string };
  programa: { codigo: string; nombre: string };
}

export interface CandidatasVista {
  convocatoria: { id: string; nombre: string; estado: EstadoConvocatoria; programa: { id: string; codigo: string; nombre: string } };
  /** Si con la convocatoria en su estado actual se pueden registrar matrículas (D-072). */
  admiteRegistro: boolean;
  candidatas: { postulacionId: string; asignadaEn: string; postulante: PersonaVista }[];
}

/** Lo único que devuelve la verificación pública (D-066, D-074): ningún dato personal. */
export interface VerificacionVista {
  valido: true;
  estado: EstadoMatricula;
  programa: string;
  convocatoria: string;
  /** DD/MM/AAAA, hora de Ecuador. */
  fechaMatricula: string;
}

export interface ComprobanteDescarga {
  contenido: Readable;
  nombreOriginal: string;
  tipoMime: string;
  tamano: number;
}

const persona = { select: { nombres: true, apellidos: true, correo: true, numeroIdentificacion: true } } as const;
const aPersona = (u: { nombres: string; apellidos: string; correo: string; numeroIdentificacion: string }): PersonaVista => ({
  nombres: u.nombres,
  apellidos: u.apellidos,
  correo: u.correo,
  identificacion: u.numeroIdentificacion,
});
const nombreCompleto = (u: { nombres: string; apellidos: string }) => `${u.nombres} ${u.apellidos}`;

const seleccionMatricula = {
  id: true,
  codigo: true,
  estado: true,
  postulacionId: true,
  matriculadaEn: true,
  retiradaEn: true,
  motivoRetiro: true,
  finalizadaEn: true,
  convocatoria: { select: { id: true, nombre: true, estado: true, programa: { select: { id: true, codigo: true, nombre: true } } } },
  estudiante: persona,
  responsable: { select: { nombres: true, apellidos: true } },
  retiradaPor: { select: { nombres: true, apellidos: true } },
} as const satisfies Prisma.MatriculaSelect;

type FilaMatricula = Prisma.MatriculaGetPayload<{ select: typeof seleccionMatricula }>;

/** Condición de la lista de matrículas con el alcance del coordinador. La reutilizan los reportes (§17). */
export function dondeMatriculas(filtros: { convocatoriaId?: string; estado?: EstadoMatricula }, programasCoordinador?: string[]): Prisma.MatriculaWhereInput {
  return {
    ...(filtros.convocatoriaId && { convocatoriaId: filtros.convocatoriaId }),
    ...(filtros.estado && { estado: filtros.estado }),
    ...(programasCoordinador && { convocatoria: { programaId: { in: programasCoordinador } } }),
  };
}

/**
 * Matrículas (§8). Una por postulación admitida con cupo vigente (D-067, D-071), vinculada a la
 * convocatoria (D-068). Registrar bloquea la fila de la convocatoria, igual que admisiones.
 */
@Injectable()
export class MatriculasService {
  private readonly zona: string;
  private readonly urlFrontend: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
    private readonly notificaciones: NotificacionesService,
    config: ConfigService,
    /** Identidad institucional del comprobante (D-370). Opcional para no cambiar las construcciones de las pruebas ajenas al módulo 18. */
    @Optional() private readonly institucion?: InstitucionService,
  ) {
    this.zona = config.get<string>('TIME_ZONE') ?? zonaInstitucional();
    this.urlFrontend = (config.get<string>('URL_FRONTEND') ?? 'http://localhost:3000').replace(/\/+$/, '');
  }

  // =============================================================================== gestión

  /** Postulaciones admitidas con cupo vigente que todavía no tienen matrícula. */
  async candidatas(convocatoriaId: string, programasCoordinador?: string[]): Promise<CandidatasVista> {
    const c = await this.buscarConvocatoria(convocatoriaId, programasCoordinador);
    const filas = await this.prisma.asignacionCupo.findMany({
      where: { convocatoriaId, liberadaEn: null, postulacion: { estado: 'admitida' }, matricula: null },
      select: { postulacionId: true, creadoEn: true, postulacion: { select: { postulante: persona } } },
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
    });
    return {
      convocatoria: c,
      admiteRegistro: ESTADOS_REGISTRO.includes(c.estado),
      candidatas: filas.map((a) => ({ postulacionId: a.postulacionId, asignadaEn: a.creadoEn.toISOString(), postulante: aPersona(a.postulacion.postulante) })),
    };
  }

  async listar(filtros: { convocatoriaId?: string; estado?: EstadoMatricula }, programasCoordinador?: string[]): Promise<MatriculaVista[]> {
    if (filtros.convocatoriaId) await this.buscarConvocatoria(filtros.convocatoriaId, programasCoordinador);
    const filas = await this.prisma.matricula.findMany({
      where: dondeMatriculas(filtros, programasCoordinador),
      select: seleccionMatricula,
      orderBy: [{ matriculadaEn: 'desc' }, { id: 'asc' }],
    });
    return filas.map((m) => this.aVista(m));
  }

  async ver(id: string, programasCoordinador?: string[]): Promise<MatriculaVista & { historial: HistorialMatriculaVista[] }> {
    const m = await this.buscar(id, programasCoordinador);
    const historial = await this.prisma.historialMatricula.findMany({
      where: { matriculaId: id },
      select: { id: true, estadoAnterior: true, estadoNuevo: true, motivo: true, creadoEn: true, actor: { select: { nombres: true, apellidos: true } } },
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
    });
    return {
      ...this.aVista(m),
      historial: historial.map((h) => ({
        id: h.id,
        estadoAnterior: h.estadoAnterior,
        estadoNuevo: h.estadoNuevo,
        motivo: h.motivo,
        creadoEn: h.creadoEn.toISOString(),
        actor: h.actor ? nombreCompleto(h.actor) : null,
      })),
    };
  }

  /**
   * Registro manual (D-067) desde una postulación admitida con cupo vigente. El comprobante se genera
   * y se guarda antes de la transacción; si esta falla, el archivo se descarta.
   */
  async registrar(actor: Actor, postulacionId: string, programasCoordinador?: string[]): Promise<MatriculaVista> {
    const p = await this.prisma.postulacion.findUnique({
      where: { id: postulacionId },
      select: {
        id: true,
        estado: true,
        convocatoriaId: true,
        postulanteId: true,
        postulante: { select: { nombres: true, apellidos: true, numeroIdentificacion: true } },
        convocatoria: { select: { nombre: true, programaId: true, programa: { select: { nombre: true } } } },
      },
    });
    // Para el coordinador, una postulación de otro programa es igual que una inexistente.
    if (!p || p.estado === 'borrador' || (programasCoordinador && !programasCoordinador.includes(p.convocatoria.programaId))) {
      throw noEncontrado('La postulación no existe.');
    }
    if (p.estado !== 'admitida') throw conflicto('no-admitida', 'Solo se matricula a quien está admitido.');

    const codigo = nuevoCodigo();
    const matriculadaEn = new Date();
    const pdf = await generarComprobante({
      codigo,
      estudiante: { nombres: p.postulante.nombres, apellidos: p.postulante.apellidos, identificacion: p.postulante.numeroIdentificacion },
      programa: p.convocatoria.programa.nombre,
      convocatoria: p.convocatoria.nombre,
      matriculadaEn,
      urlVerificacion: `${this.urlFrontend}/verificar/${formatearCodigo(codigo)}`,
      zona: this.zona,
      institucion: await this.institucion?.identidadParaDocumentos(),
    });
    const archivo = await this.archivos.guardarGenerado(pdf, `comprobante-matricula-${codigo}.pdf`, 'application/pdf');

    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        await bloquearConvocatoria(tx, p.convocatoriaId);
        // La lectura de arriba pudo quedar vieja mientras esperábamos el bloqueo: se confirma todo.
        const vigente = await tx.postulacion.findUnique({ where: { id: p.id }, select: { estado: true } });
        if (vigente?.estado !== 'admitida') throw conflicto('no-admitida', 'Solo se matricula a quien está admitido.');
        const asignacion = await tx.asignacionCupo.findFirst({ where: { postulacionId: p.id, liberadaEn: null }, select: { id: true } });
        if (!asignacion) throw conflicto('sin-cupo-vigente', 'La postulación no tiene un cupo vigente asignado.');
        const c = await tx.convocatoria.findUnique({ where: { id: p.convocatoriaId }, select: { estado: true } });
        if (!c || !ESTADOS_REGISTRO.includes(c.estado)) {
          throw conflicto('convocatoria-no-admite', 'Solo se registran matrículas con la convocatoria en Preparación o En curso.');
        }
        if (await tx.matricula.findUnique({ where: { postulacionId: p.id }, select: { id: true } })) {
          throw conflicto('ya-matriculada', 'Esta postulación ya tiene una matrícula.');
        }
        const comprobante = await tx.archivo.create({ data: { ...archivo, subidoPorId: actor.id }, select: { id: true } });
        const m = await tx.matricula.create({
          data: {
            codigo,
            postulacionId: p.id,
            convocatoriaId: p.convocatoriaId,
            estudianteId: p.postulanteId,
            asignacionCupoId: asignacion.id,
            matriculadaEn,
            responsableId: actor.id,
            comprobanteId: comprobante.id,
          },
          select: { id: true },
        });
        await tx.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: actor.id } });
        await this.auditoria.registrar(
          {
            actorId: actor.id,
            accion: 'matricula.registrada',
            recurso: 'matricula',
            recursoId: m.id,
            valorNuevo: { postulacionId: p.id, convocatoriaId: p.convocatoriaId, estado: 'vigente' },
            direccionIp: actor.direccionIp,
          },
          tx,
        );
        // Aviso a la persona matriculada (D-293); sin código ni datos del comprobante (D-297).
        await this.notificaciones.emitir({ tipo: 'matricula_registrada', claveEvento: `matricula.registrada:${m.id}`, recurso: 'matricula', recursoId: m.id, datos: { matriculaId: m.id } }, tx);
        return m.id;
      }, OPCIONES_TX);
    } catch (e) {
      await this.archivos.descartar(archivo.claveAlmacenamiento);
      // Dos registros simultáneos de la misma postulación: el índice único deja pasar solo uno.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw conflicto('ya-matriculada', 'Esta postulación ya tiene una matrícula.');
      }
      throw e;
    }
    // La matrícula ya está confirmada: si la relectura falla, el comprobante no se descarta.
    return this.aVista(await this.buscar(id));
  }

  /** Retiro con motivo (D-065, D-073). No libera el cupo ni cambia la postulación (D-071). */
  async retirar(actor: Actor, id: string, motivo: string, programasCoordinador?: string[]): Promise<MatriculaVista> {
    await this.buscar(id, programasCoordinador);
    const motivoLimpio = motivo?.trim() ?? '';
    if (motivoLimpio.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo del retiro.');

    await this.prisma.$transaction(async (tx) => {
      const ahora = new Date();
      const { count } = await tx.matricula.updateMany({
        where: { id, estado: 'vigente' },
        data: { estado: 'retirada', retiradaEn: ahora, motivoRetiro: motivoLimpio, retiradaPorId: actor.id },
      });
      if (count !== 1) throw conflicto('matricula-no-vigente', 'Solo se retira una matrícula vigente.');
      await tx.historialMatricula.create({ data: { matriculaId: id, estadoAnterior: 'vigente', estadoNuevo: 'retirada', actorId: actor.id, motivo: motivoLimpio } });
      // D-108: sale de sus grupos y la pertenencia queda en el historial.
      await cerrarPertenenciasDeMatricula(tx, this.auditoria, id, motivoLimpio, actor);
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'matricula.retirada',
          recurso: 'matricula',
          recursoId: id,
          valorAnterior: { estado: 'vigente' },
          valorNuevo: { estado: 'retirada' },
          motivo: motivoLimpio,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    }, OPCIONES_TX);
    return this.aVista(await this.buscar(id));
  }

  /**
   * D-069: al cerrar la convocatoria, las matrículas vigentes pasan a Finalizada. Se llama dentro de la
   * misma transacción del cierre. Devuelve cuántas se finalizaron.
   */
  async finalizarVigentes(tx: Cliente, convocatoriaId: string, actorId: string | null, direccionIp?: string | null): Promise<number> {
    const vigentes = await tx.matricula.findMany({ where: { convocatoriaId, estado: 'vigente' }, select: { id: true, convocatoria: { select: { programaId: true } } }, orderBy: { id: 'asc' } });
    let finalizadas = 0;
    for (const { id, convocatoria } of vigentes) {
      const { count } = await tx.matricula.updateMany({ where: { id, estado: 'vigente' }, data: { estado: 'finalizada', finalizadaEn: new Date() } });
      if (count !== 1) continue;
      finalizadas += 1;
      const motivo = 'La convocatoria se cerró.';
      await tx.historialMatricula.create({ data: { matriculaId: id, estadoAnterior: 'vigente', estadoNuevo: 'finalizada', actorId, motivo } });
      await this.auditoria.registrar(
        { actorId, accion: 'matricula.finalizada', recurso: 'matricula', recursoId: id, programaId: convocatoria.programaId, valorAnterior: { estado: 'vigente' }, valorNuevo: { estado: 'finalizada' }, motivo, direccionIp },
        tx,
      );
    }
    return finalizadas;
  }

  /**
   * D-075: al cancelar la convocatoria, las matrículas vigentes pasan a Retirada con el motivo «Convocatoria cancelada».
   * Se llama dentro de la misma transacción de la cancelación. No libera cupos (D-071). Devuelve cuántas se retiraron.
   */
  async retirarVigentesPorCancelacion(tx: Cliente, convocatoriaId: string, actorId: string, direccionIp?: string | null): Promise<number> {
    // Todas las matrículas vigentes se bloquean antes de tocar ningún grupo: así un retiro individual simultáneo (que bloquea
    // su matrícula y luego sus grupos) nunca se cruza con este bucle (sin 40P01).
    await tx.$queryRaw`SELECT id FROM matriculas WHERE convocatoria_id = ${convocatoriaId} AND estado = 'vigente' ORDER BY id FOR UPDATE`;
    const vigentes = await tx.matricula.findMany({ where: { convocatoriaId, estado: 'vigente' }, select: { id: true, convocatoria: { select: { programaId: true } } }, orderBy: { id: 'asc' } });
    let retiradas = 0;
    const motivo = 'Convocatoria cancelada';
    for (const { id, convocatoria } of vigentes) {
      const { count } = await tx.matricula.updateMany({
        where: { id, estado: 'vigente' },
        data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: motivo, retiradaPorId: actorId },
      });
      if (count !== 1) continue;
      retiradas += 1;
      await tx.historialMatricula.create({ data: { matriculaId: id, estadoAnterior: 'vigente', estadoNuevo: 'retirada', actorId, motivo } });
      await this.auditoria.registrar(
        { actorId, accion: 'matricula.retirada', recurso: 'matricula', recursoId: id, programaId: convocatoria.programaId, valorAnterior: { estado: 'vigente' }, valorNuevo: { estado: 'retirada', origen: 'cancelacion-convocatoria' }, motivo, direccionIp },
        tx,
      );
      // D-108: también salen de sus grupos, con el motivo de la cancelación.
      await cerrarPertenenciasDeMatricula(tx, this.auditoria, id, motivo, { id: actorId, direccionIp });
    }
    return retiradas;
  }

  async comprobante(id: string, actorId: string, programasCoordinador?: string[]): Promise<ComprobanteDescarga> {
    await this.buscar(id, programasCoordinador);
    return this.descarga({ id }, actorId, false);
  }

  // =============================================================================== estudiante

  async misMatriculas(usuarioId: string): Promise<MiMatriculaVista[]> {
    const filas = await this.prisma.matricula.findMany({
      where: { estudianteId: usuarioId },
      select: {
        id: true,
        codigo: true,
        estado: true,
        matriculadaEn: true,
        retiradaEn: true,
        finalizadaEn: true,
        convocatoria: { select: { id: true, nombre: true, programa: { select: { codigo: true, nombre: true } } } },
      },
      orderBy: [{ matriculadaEn: 'desc' }, { id: 'asc' }],
    });
    return filas.map((m) => ({
      id: m.id,
      codigo: formatearCodigo(m.codigo),
      estado: m.estado,
      matriculadaEn: m.matriculadaEn.toISOString(),
      retiradaEn: m.retiradaEn?.toISOString() ?? null,
      finalizadaEn: m.finalizadaEn?.toISOString() ?? null,
      convocatoria: { id: m.convocatoria.id, nombre: m.convocatoria.nombre },
      programa: m.convocatoria.programa,
    }));
  }

  async miComprobante(usuarioId: string, id: string): Promise<ComprobanteDescarga> {
    // Una matrícula ajena es igual que una inexistente.
    return this.descarga({ id, estudianteId: usuarioId }, usuarioId, true);
  }

  // =============================================================================== verificación pública

  /** D-066, D-074: solo validez, estado, programa, convocatoria y fecha. Un código mal formado o desconocido es un 404 genérico. */
  async verificar(entrada: string): Promise<VerificacionVista> {
    const codigo = normalizarCodigo(entrada ?? '');
    const desconocido = () => noEncontrado('No se encontró un comprobante con ese código.');
    if (!codigoValido(codigo)) throw desconocido();
    const m = await this.prisma.matricula.findUnique({
      where: { codigo },
      select: { estado: true, matriculadaEn: true, convocatoria: { select: { nombre: true, programa: { select: { nombre: true } } } } },
    });
    if (!m) throw desconocido();
    return {
      valido: true,
      estado: m.estado,
      programa: m.convocatoria.programa.nombre,
      convocatoria: m.convocatoria.nombre,
      fechaMatricula: formatoFecha(m.matriculadaEn, this.zona),
    };
  }

  // =============================================================================== auxiliares

  /** D-313 ampliada: el comprobante lo genera el sistema, así que toda descarga de la gestión se audita (también la de quien lo registró); la del propio estudiante, no. */
  private async descarga(where: Prisma.MatriculaWhereInput, actorId: string, esDueno: boolean): Promise<ComprobanteDescarga> {
    const m = await this.prisma.matricula.findFirst({
      where,
      select: { id: true, convocatoria: { select: { programaId: true } }, comprobante: { select: { id: true, claveAlmacenamiento: true, nombreOriginal: true, tipoMime: true, tamano: true, estado: true, subidoPorId: true } } },
    });
    if (!m) throw noEncontrado('La matrícula no existe.');
    const { nombreOriginal, tipoMime, tamano } = m.comprobante;
    const contenido = await this.archivos.abrir(m.comprobante, {
      actorId,
      auditar: !esDueno,
      contexto: { matriculaId: m.id, origen: 'comprobante_matricula' },
      programaId: m.convocatoria.programaId,
    });
    return { nombreOriginal, tipoMime, tamano, contenido };
  }

  private async buscarConvocatoria(id: string, programasCoordinador?: string[]) {
    const c = await this.prisma.convocatoria.findUnique({
      where: { id },
      select: { id: true, nombre: true, estado: true, programa: { select: { id: true, codigo: true, nombre: true } } },
    });
    // Para el coordinador, una convocatoria de otro programa es igual que una inexistente.
    if (!c || (programasCoordinador && !programasCoordinador.includes(c.programa.id))) throw noEncontrado('La convocatoria no existe.');
    return c;
  }

  private async buscar(id: string, programasCoordinador?: string[]): Promise<FilaMatricula> {
    const m = await this.prisma.matricula.findUnique({ where: { id }, select: seleccionMatricula });
    if (!m || (programasCoordinador && !programasCoordinador.includes(m.convocatoria.programa.id))) throw noEncontrado('La matrícula no existe.');
    return m;
  }

  private aVista(m: FilaMatricula): MatriculaVista {
    return {
      id: m.id,
      codigo: formatearCodigo(m.codigo),
      estado: m.estado,
      postulacionId: m.postulacionId,
      matriculadaEn: m.matriculadaEn.toISOString(),
      retiradaEn: m.retiradaEn?.toISOString() ?? null,
      motivoRetiro: m.motivoRetiro,
      finalizadaEn: m.finalizadaEn?.toISOString() ?? null,
      convocatoria: { id: m.convocatoria.id, nombre: m.convocatoria.nombre, estado: m.convocatoria.estado },
      programa: m.convocatoria.programa,
      estudiante: aPersona(m.estudiante),
      responsable: nombreCompleto(m.responsable),
      retiradaPor: m.retiradaPor ? nombreCompleto(m.retiradaPor) : null,
    };
  }
}
