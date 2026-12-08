import { Injectable } from '@nestjs/common';
import { FORMATOS_ENTREGA } from '../archivos/validacion.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import { tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { Prisma } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoObligatorio, textoOpcional } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { exigirGestion, exigirLectura, OPCIONES_TX, type Tx } from './comun.js';
import { MAX_OPCIONES, type PreguntaDto, type TemaDto } from './dto.js';
import { configAdjuntos, esAbierta, gestionEvaluaciones, type ConfigAdjuntos, type TipoPregunta } from './reglas.js';

// ------------------------------------------------------------------------------- vistas

export interface OpcionTutorVista {
  id: string;
  orden: number;
  texto: string;
  correcta: boolean;
}

export interface TemaVista {
  id: string;
  nombre: string;
  totalPreguntas: number;
}

export interface VersionPreguntaVista {
  numero: number;
  enunciado: string;
  motivo: string | null;
  autor: string;
  creadoEn: FechaHoraVista;
  opciones: OpcionTutorVista[];
  /** Solo en las abiertas (D-209): nulo = no admite adjuntos. */
  adjuntos: ConfigAdjuntos | null;
  /** Solo en las abiertas (D-214). */
  respuestaModelo: string | null;
}

export interface PreguntaVista {
  id: string;
  asignaturaId: string;
  tipo: TipoPregunta;
  tema: { id: string; nombre: string } | null;
  versionActual: number;
  archivada: boolean;
  enunciado: string;
  opciones: OpcionTutorVista[];
  adjuntos: ConfigAdjuntos | null;
  respuestaModelo: string | null;
  /** Evaluaciones que usan alguna versión de la pregunta. */
  enEvaluaciones: number;
  creadaPor: string;
  creadaEn: FechaHoraVista;
  /** Solo en el detalle. */
  versiones?: VersionPreguntaVista[];
}

export interface BancoVista {
  asignatura: { id: string; nombre: string };
  curso: { id: string; nombre: string };
  soloLectura: boolean;
  temas: TemaVista[];
  preguntas: PreguntaVista[];
}

const seleccionVersion = {
  numero: true,
  enunciado: true,
  motivo: true,
  creadoEn: true,
  permiteAdjuntos: true,
  formatosAdjuntos: true,
  tamanoMaximoMb: true,
  maxAdjuntos: true,
  respuestaModelo: true,
  autor: { select: { nombres: true, apellidos: true } },
  opciones: { orderBy: { orden: 'asc' as const }, select: { id: true, orden: true, texto: true, correcta: true } },
} as const satisfies Prisma.VersionPreguntaSelect;

const seleccionPregunta = {
  id: true,
  asignaturaId: true,
  tipo: true,
  versionActual: true,
  archivadaEn: true,
  creadoEn: true,
  tema: { select: { id: true, nombre: true } },
  creadoPor: { select: { nombres: true, apellidos: true } },
  versiones: { orderBy: { numero: 'desc' as const }, select: { ...seleccionVersion, id: true, _count: { select: { enEvaluaciones: true } } } },
} as const satisfies Prisma.PreguntaSelect;

type FilaPregunta = Prisma.PreguntaGetPayload<{ select: typeof seleccionPregunta }>;

const nombreDe = (p: { nombres: string; apellidos: string }) => `${p.nombres} ${p.apellidos}`;

function versionVista(v: FilaPregunta['versiones'][number]): VersionPreguntaVista {
  return { numero: v.numero, enunciado: v.enunciado, motivo: v.motivo, autor: nombreDe(v.autor), creadoEn: fechaHoraVista(v.creadoEn), opciones: v.opciones, adjuntos: configAdjuntos(v), respuestaModelo: v.respuestaModelo };
}

export function preguntaVista(f: FilaPregunta, conVersiones = false): PreguntaVista {
  const actual = f.versiones.find((v) => v.numero === f.versionActual) ?? f.versiones[0]!;
  return {
    id: f.id,
    asignaturaId: f.asignaturaId,
    tipo: f.tipo,
    tema: f.tema,
    versionActual: f.versionActual,
    archivada: f.archivadaEn !== null,
    enunciado: actual.enunciado,
    opciones: actual.opciones,
    adjuntos: configAdjuntos(actual),
    respuestaModelo: actual.respuestaModelo,
    enEvaluaciones: f.versiones.reduce((a, v) => a + v._count.enEvaluaciones, 0),
    creadaPor: nombreDe(f.creadoPor),
    creadaEn: fechaHoraVista(f.creadoEn),
    ...(conVersiones ? { versiones: f.versiones.map(versionVista) } : {}),
  };
}

// ------------------------------------------------------------------------------- validación de la pregunta

export interface OpcionValida {
  orden: number;
  texto: string;
  correcta: boolean;
}

export interface DatosPregunta {
  tipo: TipoPregunta;
  enunciado: string;
  opciones: OpcionValida[];
  adjuntos: ConfigAdjuntos | null;
  respuestaModelo: string | null;
}

/** Adjuntos de una abierta (D-209): formatos de D-137 sin repetir, de 1 a 20 MB y de 1 a 5 archivos (los DTO ya acotan los números). */
function adjuntosValidos(dto: PreguntaDto): ConfigAdjuntos | null {
  if (!dto.adjuntos) return null;
  const formatos = [...new Set(dto.adjuntos.formatos.map((f) => f.trim().toLowerCase()))];
  if (!formatos.length) throw solicitudIncorrecta('formatos-requeridos', 'Elige al menos un formato de archivo.');
  const permitidos: readonly string[] = FORMATOS_ENTREGA;
  if (formatos.some((f) => !permitidos.includes(f))) throw solicitudIncorrecta('formato-invalido', `Los formatos permitidos son: ${FORMATOS_ENTREGA.join(', ')}.`);
  return { formatos: FORMATOS_ENTREGA.filter((f) => formatos.includes(f)), tamanoMaximoMb: dto.adjuntos.tamanoMaximoMb, maxArchivos: dto.adjuntos.maxArchivos };
}

/**
 * Reglas del tipo (la base las vuelve a comprobar): única 1 correcta; múltiple ≥ 1; verdadero/falso fijo con «Verdadero» y «Falso»;
 * respuesta corta y larga sin opciones, con adjuntos y respuesta modelo opcionales (D-209, D-214).
 */
export function datosDePregunta(dto: PreguntaDto): DatosPregunta {
  const enunciado = textoObligatorio(dto.enunciado);
  if (!enunciado) throw solicitudIncorrecta('enunciado-vacio', 'Escribe el enunciado.');
  const respuestaModelo = textoOpcional(dto.respuestaModelo) ?? null;
  if (esAbierta(dto.tipo)) {
    if (dto.opciones?.length || typeof dto.verdadera === 'boolean') throw solicitudIncorrecta('opciones-no-admitidas', 'Una pregunta de respuesta corta o larga no lleva opciones.');
    return { tipo: dto.tipo, enunciado, opciones: [], adjuntos: adjuntosValidos(dto), respuestaModelo };
  }
  if (dto.adjuntos) throw solicitudIncorrecta('adjuntos-no-admitidos', 'Solo las preguntas de respuesta corta o larga admiten adjuntos.');
  if (respuestaModelo) throw solicitudIncorrecta('respuesta-modelo-no-admitida', 'Solo las preguntas de respuesta corta o larga llevan respuesta modelo.');
  if (dto.tipo === 'verdadero_falso') {
    if (dto.opciones?.length) throw solicitudIncorrecta('opciones-no-admitidas', 'Una pregunta de verdadero o falso no lleva opciones: indica solo si es verdadera.');
    if (typeof dto.verdadera !== 'boolean') throw solicitudIncorrecta('respuesta-requerida', 'Indica si la afirmación es verdadera o falsa.');
    return { tipo: dto.tipo, enunciado, opciones: [{ orden: 1, texto: 'Verdadero', correcta: dto.verdadera }, { orden: 2, texto: 'Falso', correcta: !dto.verdadera }], adjuntos: null, respuestaModelo: null };
  }
  if (typeof dto.verdadera === 'boolean') throw solicitudIncorrecta('opciones-no-admitidas', 'Solo las preguntas de verdadero o falso usan «verdadera».');
  const opciones = (dto.opciones ?? []).map((o, i) => ({ orden: i + 1, texto: textoObligatorio(o.texto), correcta: o.correcta }));
  if (opciones.length < 2) throw solicitudIncorrecta('opciones-insuficientes', 'Una pregunta de selección necesita al menos 2 opciones.');
  if (opciones.length > MAX_OPCIONES) throw solicitudIncorrecta('opciones-excedidas', `Una pregunta admite como mucho ${MAX_OPCIONES} opciones.`);
  if (opciones.some((o) => !o.texto)) throw solicitudIncorrecta('opcion-vacia', 'Cada opción necesita texto.');
  if (new Set(opciones.map((o) => o.texto.toLowerCase())).size !== opciones.length) throw solicitudIncorrecta('opciones-repetidas', 'Las opciones no pueden repetirse.');
  const correctas = opciones.filter((o) => o.correcta).length;
  if (dto.tipo === 'seleccion_unica' && correctas !== 1) throw solicitudIncorrecta('correcta-unica', 'Marca exactamente una opción como correcta.');
  if (dto.tipo === 'seleccion_multiple' && correctas < 1) throw solicitudIncorrecta('correctas-requeridas', 'Marca al menos una opción como correcta.');
  return { tipo: dto.tipo, enunciado, opciones, adjuntos: null, respuestaModelo: null };
}

function mismasOpciones(a: OpcionValida[], b: OpcionValida[]): boolean {
  return a.length === b.length && a.every((o, i) => o.orden === b[i]!.orden && o.texto === b[i]!.texto && o.correcta === b[i]!.correcta);
}

/** El banco de una asignatura, compartido por sus tutores (D-185): temas, preguntas, versiones y copia entre asignaturas. */
@Injectable()
export class BancoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  // ================================================================================ consulta

  async deAsignatura(usuarioId: string, asignaturaId: string, filtros: { temaId?: string; archivadas?: boolean } = {}): Promise<BancoVista> {
    const a = await exigirLectura(this.prisma, usuarioId, asignaturaId);
    const [temas, preguntas] = await Promise.all([
      this.prisma.temaPregunta.findMany({ where: { asignaturaId }, select: { id: true, nombre: true, _count: { select: { preguntas: true } } }, orderBy: [{ nombre: 'asc' }, { id: 'asc' }] }),
      this.prisma.pregunta.findMany({
        where: { asignaturaId, ...(filtros.temaId ? { temaId: filtros.temaId } : {}), ...(filtros.archivadas ? {} : { archivadaEn: null }) },
        select: seleccionPregunta,
        orderBy: [{ creadoEn: 'desc' }, { id: 'asc' }],
      }),
    ]);
    return {
      asignatura: { id: a.id, nombre: a.nombre },
      curso: { id: a.curso.id, nombre: a.curso.nombre },
      soloLectura: gestionEvaluaciones(a.curso.convocatoria.estado) !== 'gestion',
      temas: temas.map((t) => ({ id: t.id, nombre: t.nombre, totalPreguntas: t._count.preguntas })),
      preguntas: preguntas.map((p) => preguntaVista(p)),
    };
  }

  async temas(usuarioId: string, asignaturaId: string): Promise<{ temas: TemaVista[] }> {
    await exigirLectura(this.prisma, usuarioId, asignaturaId);
    const temas = await this.prisma.temaPregunta.findMany({ where: { asignaturaId }, select: { id: true, nombre: true, _count: { select: { preguntas: true } } }, orderBy: [{ nombre: 'asc' }, { id: 'asc' }] });
    return { temas: temas.map((t) => ({ id: t.id, nombre: t.nombre, totalPreguntas: t._count.preguntas })) };
  }

  async detalle(usuarioId: string, preguntaId: string): Promise<PreguntaVista> {
    const previo = await this.prisma.pregunta.findUnique({ where: { id: preguntaId }, select: { asignaturaId: true } });
    if (!previo || !(await this.alcanza(usuarioId, previo.asignaturaId))) throw noEncontrado('La pregunta no existe.');
    return this.vista(this.prisma, preguntaId, true);
  }

  // ================================================================================ temas (D-186)

  async crearTema(actor: Actor, asignaturaId: string, dto: TemaDto): Promise<TemaVista> {
    const nombre = textoObligatorio(dto.nombre);
    if (!nombre) throw solicitudIncorrecta('nombre-vacio', 'Escribe el nombre del tema.');
    const id = await this.prisma.$transaction(async (tx) => {
      await exigirGestion(tx, actor.id, asignaturaId);
      const tema = await this.conNombreUnico(() => tx.temaPregunta.create({ data: { asignaturaId, nombre }, select: { id: true } }));
      await this.auditoria.registrar({ actorId: actor.id, accion: 'tema_pregunta.creado', recurso: 'tema_pregunta', recursoId: tema.id, valorNuevo: { asignaturaId, nombre }, direccionIp: actor.direccionIp }, tx);
      return tema.id;
    }, OPCIONES_TX);
    return { id, nombre, totalPreguntas: 0 };
  }

  async editarTema(actor: Actor, temaId: string, dto: TemaDto): Promise<TemaVista> {
    const nombre = textoObligatorio(dto.nombre);
    if (!nombre) throw solicitudIncorrecta('nombre-vacio', 'Escribe el nombre del tema.');
    return this.prisma.$transaction(async (tx) => {
      const previo = await tx.temaPregunta.findUnique({ where: { id: temaId }, select: { asignaturaId: true } });
      if (!previo) throw noEncontrado('El tema no existe.');
      await exigirGestion(tx, actor.id, previo.asignaturaId, 'El tema no existe.');
      const tema = await tx.temaPregunta.findUniqueOrThrow({ where: { id: temaId }, select: { nombre: true } });
      if (tema.nombre !== nombre) {
        await this.conNombreUnico(() => tx.temaPregunta.update({ where: { id: temaId }, data: { nombre } }));
        await this.auditoria.registrar({ actorId: actor.id, accion: 'tema_pregunta.editado', recurso: 'tema_pregunta', recursoId: temaId, valorAnterior: { nombre: tema.nombre }, valorNuevo: { nombre }, direccionIp: actor.direccionIp }, tx);
      }
      return { id: temaId, nombre, totalPreguntas: await tx.pregunta.count({ where: { temaId } }) };
    }, OPCIONES_TX);
  }

  // ================================================================================ preguntas

  async crear(actor: Actor, asignaturaId: string, dto: PreguntaDto): Promise<PreguntaVista> {
    const datos = datosDePregunta(dto);
    const id = await this.prisma.$transaction(async (tx) => {
      await exigirGestion(tx, actor.id, asignaturaId);
      const temaId = await this.temaValido(tx, asignaturaId, dto.temaId);
      const id = await this.insertar(tx, actor, asignaturaId, temaId, datos, textoOpcional(dto.motivo) ?? null);
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'pregunta.creada', recurso: 'pregunta', recursoId: id, valorNuevo: { asignaturaId, temaId, version: 1, ...datos } as unknown as Prisma.InputJsonObject, direccionIp: actor.direccionIp },
        tx,
      );
      return id;
    }, OPCIONES_TX);
    return this.vista(this.prisma, id, true);
  }

  /** PUT: una versión NUEVA con todos los datos. Las evaluaciones ya fijadas a una versión anterior no cambian (D-187). */
  async editar(actor: Actor, preguntaId: string, dto: PreguntaDto): Promise<PreguntaVista> {
    const datos = datosDePregunta(dto);
    await this.prisma.$transaction(async (tx) => {
      const previo = await tx.pregunta.findUnique({ where: { id: preguntaId }, select: { asignaturaId: true } });
      if (!previo) throw noEncontrado('La pregunta no existe.');
      await exigirGestion(tx, actor.id, previo.asignaturaId, 'La pregunta no existe.');
      await tx.$queryRaw`SELECT id FROM preguntas WHERE id = ${preguntaId} FOR UPDATE`;
      const p = await tx.pregunta.findUniqueOrThrow({ where: { id: preguntaId }, select: { tipo: true, temaId: true, versionActual: true, archivadaEn: true, asignaturaId: true } });
      if (p.archivadaEn) throw conflicto('pregunta-archivada', 'La pregunta está archivada: no se edita.');
      if (datos.tipo !== p.tipo) throw conflicto('tipo-no-editable', 'El tipo de una pregunta no cambia: crea otra pregunta.');
      const temaId = await this.temaValido(tx, p.asignaturaId, dto.temaId);
      const actual = await tx.versionPregunta.findUniqueOrThrow({
        where: { preguntaId_numero: { preguntaId, numero: p.versionActual } },
        select: {
          enunciado: true,
          permiteAdjuntos: true,
          formatosAdjuntos: true,
          tamanoMaximoMb: true,
          maxAdjuntos: true,
          respuestaModelo: true,
          opciones: { orderBy: { orden: 'asc' }, select: { orden: true, texto: true, correcta: true } },
        },
      });
      const igual =
        actual.enunciado === datos.enunciado &&
        mismasOpciones(actual.opciones, datos.opciones) &&
        JSON.stringify(configAdjuntos(actual)) === JSON.stringify(datos.adjuntos) &&
        actual.respuestaModelo === datos.respuestaModelo;
      if (igual && temaId === p.temaId) return;
      if (igual) {
        // Solo cambia el tema: no es contenido, no crea una versión.
        await tx.pregunta.update({ where: { id: preguntaId }, data: { temaId } });
        await this.auditoria.registrar({ actorId: actor.id, accion: 'pregunta.tema_cambiado', recurso: 'pregunta', recursoId: preguntaId, valorAnterior: { temaId: p.temaId }, valorNuevo: { temaId }, direccionIp: actor.direccionIp }, tx);
        return;
      }
      const numero = p.versionActual + 1;
      const motivo = textoOpcional(dto.motivo) ?? null;
      await this.insertarVersion(tx, actor.id, preguntaId, numero, datos, motivo);
      await tx.pregunta.update({ where: { id: preguntaId }, data: { versionActual: numero, temaId } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'pregunta.version_creada', recurso: 'pregunta', recursoId: preguntaId, valorAnterior: { version: p.versionActual, ...actual } as unknown as Prisma.InputJsonObject, valorNuevo: { version: numero, temaId, ...datos } as unknown as Prisma.InputJsonObject, motivo, direccionIp: actor.direccionIp },
        tx,
      );
    }, OPCIONES_TX);
    return this.vista(this.prisma, preguntaId, true);
  }

  /** Archivar no borra: la pregunta sale del banco y de las evaluaciones nuevas, y las evaluaciones que ya la usan la conservan. */
  async archivar(actor: Actor, preguntaId: string): Promise<PreguntaVista> {
    await this.prisma.$transaction(async (tx) => {
      const previo = await tx.pregunta.findUnique({ where: { id: preguntaId }, select: { asignaturaId: true } });
      if (!previo) throw noEncontrado('La pregunta no existe.');
      await exigirGestion(tx, actor.id, previo.asignaturaId, 'La pregunta no existe.');
      const { count } = await tx.pregunta.updateMany({ where: { id: preguntaId, archivadaEn: null }, data: { archivadaEn: new Date() } });
      if (count !== 1) throw conflicto('pregunta-archivada', 'La pregunta ya está archivada.');
      await this.auditoria.registrar({ actorId: actor.id, accion: 'pregunta.archivada', recurso: 'pregunta', recursoId: preguntaId, valorAnterior: { archivada: false }, valorNuevo: { archivada: true }, direccionIp: actor.direccionIp }, tx);
    }, OPCIONES_TX);
    return this.vista(this.prisma, preguntaId, true);
  }

  /**
   * D-185: copia la ÚLTIMA versión de preguntas de otras asignaturas que el tutor alcanza, como preguntas nuevas (versión 1) de la
   * asignatura destino. El tema se busca por nombre en el destino y, si no existe, se crea.
   */
  async copiar(actor: Actor, destinoId: string, preguntaIds: string[]): Promise<{ copiadas: PreguntaVista[] }> {
    const ids = [...new Set(preguntaIds)];
    const nuevas = await this.prisma.$transaction(async (tx) => {
      await exigirGestion(tx, actor.id, destinoId);
      const creadas: string[] = [];
      for (const origenId of ids) {
        const o = await tx.pregunta.findUnique({
          where: { id: origenId },
          select: { id: true, asignaturaId: true, tipo: true, versionActual: true, archivadaEn: true, tema: { select: { nombre: true } } },
        });
        // Solo lo que el tutor alcanza (en cualquier curso no Cancelado): lo demás «no existe».
        if (!o || !(await tutorAlcanzaAsignatura(tx, actor.id, o.asignaturaId))) throw noEncontrado('La pregunta no existe.');
        const cursoOrigen = await tx.asignatura.findUniqueOrThrow({ where: { id: o.asignaturaId }, select: { curso: { select: { convocatoriaId: true } } } });
        await leerEstadoBloqueando(tx, cursoOrigen.curso.convocatoriaId);
        if (o.asignaturaId === destinoId) throw solicitudIncorrecta('misma-asignatura', 'Copia preguntas de OTRA asignatura: estas ya están en el banco.');
        if (o.archivadaEn) throw conflicto('pregunta-archivada', 'Una pregunta archivada no se copia.');
        const v = await tx.versionPregunta.findUniqueOrThrow({
          where: { preguntaId_numero: { preguntaId: origenId, numero: o.versionActual } },
          select: {
            enunciado: true,
            permiteAdjuntos: true,
            formatosAdjuntos: true,
            tamanoMaximoMb: true,
            maxAdjuntos: true,
            respuestaModelo: true,
            opciones: { orderBy: { orden: 'asc' }, select: { orden: true, texto: true, correcta: true } },
          },
        });
        let temaId: string | null = null;
        if (o.tema) temaId = await this.temaPorNombre(tx, actor, destinoId, o.tema.nombre);
        const datos: DatosPregunta = { tipo: o.tipo, enunciado: v.enunciado, opciones: v.opciones, adjuntos: configAdjuntos(v), respuestaModelo: v.respuestaModelo };
        const id = await this.insertar(tx, actor, destinoId, temaId, datos, null);
        creadas.push(id);
        await this.auditoria.registrar(
          { actorId: actor.id, accion: 'pregunta.copiada', recurso: 'pregunta', recursoId: id, valorNuevo: { origenId, asignaturaOrigenId: o.asignaturaId, asignaturaId: destinoId, versionOrigen: o.versionActual }, direccionIp: actor.direccionIp },
          tx,
        );
      }
      return creadas;
    }, OPCIONES_TX);
    return { copiadas: await Promise.all(nuevas.map((id) => this.vista(this.prisma, id, false))) };
  }

  // ================================================================================ auxiliares

  private alcanza(usuarioId: string, asignaturaId: string) {
    return this.prisma.asignatura
      .findUnique({ where: { id: asignaturaId }, select: { curso: { select: { convocatoria: { select: { estado: true } } } } } })
      .then(async (a) => !!a && a.curso.convocatoria.estado !== 'cancelada' && (await tutorAlcanzaAsignatura(this.prisma, usuarioId, asignaturaId)));
  }

  private async vista(cliente: Pick<PrismaService, 'pregunta'> | Tx, id: string, conVersiones: boolean): Promise<PreguntaVista> {
    const f = await cliente.pregunta.findUniqueOrThrow({ where: { id }, select: seleccionPregunta });
    return preguntaVista(f, conVersiones);
  }

  private async temaValido(tx: Tx, asignaturaId: string, temaId: string | null | undefined): Promise<string | null> {
    const id = textoOpcional(temaId) ?? null;
    if (!id) return null;
    const t = await tx.temaPregunta.findFirst({ where: { id, asignaturaId }, select: { id: true } });
    if (!t) throw solicitudIncorrecta('tema-invalido', 'El tema no existe o no es de esta asignatura.');
    return t.id;
  }

  /** Tema del destino con ese nombre (sin distinguir mayúsculas) o uno nuevo. */
  private async temaPorNombre(tx: Tx, actor: Actor, asignaturaId: string, nombre: string): Promise<string> {
    const existente = await tx.temaPregunta.findFirst({ where: { asignaturaId, nombre: { equals: nombre, mode: 'insensitive' } }, select: { id: true } });
    if (existente) return existente.id;
    const nuevo = await tx.temaPregunta.create({ data: { asignaturaId, nombre }, select: { id: true } });
    await this.auditoria.registrar({ actorId: actor.id, accion: 'tema_pregunta.creado', recurso: 'tema_pregunta', recursoId: nuevo.id, valorNuevo: { asignaturaId, nombre, origen: 'copia' }, direccionIp: actor.direccionIp }, tx);
    return nuevo.id;
  }

  private async insertar(tx: Tx, actor: Actor, asignaturaId: string, temaId: string | null, datos: DatosPregunta, motivo: string | null): Promise<string> {
    const p = await tx.pregunta.create({ data: { asignaturaId, temaId, tipo: datos.tipo, creadoPorId: actor.id, versionActual: 1 }, select: { id: true } });
    await this.insertarVersion(tx, actor.id, p.id, 1, datos, motivo);
    return p.id;
  }

  private async insertarVersion(tx: Tx, autorId: string, preguntaId: string, numero: number, datos: DatosPregunta, motivo: string | null): Promise<void> {
    await tx.versionPregunta.create({
      data: {
        preguntaId,
        numero,
        enunciado: datos.enunciado,
        tipo: datos.tipo,
        motivo,
        autorId,
        permiteAdjuntos: !!datos.adjuntos,
        formatosAdjuntos: datos.adjuntos?.formatos ?? [],
        tamanoMaximoMb: datos.adjuntos?.tamanoMaximoMb ?? null,
        maxAdjuntos: datos.adjuntos?.maxArchivos ?? null,
        respuestaModelo: datos.respuestaModelo,
        opciones: { create: datos.opciones },
      },
    });
  }

  private async conNombreUnico<T>(operacion: () => Promise<T>): Promise<T> {
    try {
      return await operacion();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw conflicto('tema-duplicado', 'Ya hay un tema con ese nombre en la asignatura.');
      throw error;
    }
  }
}
