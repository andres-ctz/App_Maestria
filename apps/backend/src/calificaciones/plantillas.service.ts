import { Injectable } from '@nestjs/common';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoObligatorio } from '../institucional/comun.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { PlantillaCalificacionDto } from './dto.js';
import { nombresRepetidos, sumaEs100, sumarPuntos } from './reglas.js';

export interface Actor {
  id: string;
  direccionIp?: string | null;
}

type PlantillaConCategorias = Prisma.PlantillaCalificacionGetPayload<{ include: { categorias: true } }>;

const INCLUIR = { categorias: { orderBy: [{ orden: 'asc' as const }, { creadoEn: 'asc' as const }] } };

/** Plantillas institucionales de calificación (§12.1; D-262, D-263). Solo las gestiona el administrador. */
@Injectable()
export class PlantillasCalificacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async listar() {
    const plantillas = await this.prisma.plantillaCalificacion.findMany({ include: INCLUIR, orderBy: [{ estado: 'asc' }, { nombre: 'asc' }] });
    return plantillas.map(vista);
  }

  async obtener(id: string) {
    const plantilla = await this.prisma.plantillaCalificacion.findUnique({ where: { id }, include: INCLUIR });
    if (!plantilla) throw noEncontrado('La plantilla no existe.');
    return vista(plantilla);
  }

  /** Se crea inactiva: se activa aparte, cuando las categorías suman 100. */
  async crear(actor: Actor, dto: PlantillaCalificacionDto) {
    const { nombre, categorias } = normalizar(dto);
    return this.prisma.$transaction(async (tx) => {
      const creada = await tx.plantillaCalificacion.create({
        data: { nombre, creadoPorId: actor.id, categorias: { create: categorias.map((c, orden) => ({ ...c, orden })) } },
        include: INCLUIR,
      });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'plantilla.creada', recurso: 'plantilla_calificacion', recursoId: creada.id, valorNuevo: resumen(creada), direccionIp: actor.direccionIp },
        tx,
      );
      return vista(creada);
    });
  }

  /**
   * Edita nombre y categorías (reemplaza la lista) y sube la versión. Una plantilla activa solo admite una edición que siga sumando
   * exactamente 100; para dejarla incompleta primero hay que desactivarla. Los planes (futuros) conservan su copia (D-263).
   */
  async editar(actor: Actor, id: string, dto: PlantillaCalificacionDto) {
    const { nombre, categorias } = normalizar(dto);
    return this.prisma.$transaction(async (tx) => {
      const actual = await bloquear(tx, id);
      if (actual.estado === 'activa' && !sumaEs100(categorias.map((c) => c.puntos))) {
        throw conflicto(
          'suma-distinta-de-100',
          `Una plantilla activa debe seguir sumando 100 puntos; con estos cambios suma ${formato(sumarPuntos(categorias.map((c) => c.puntos)))}. Desactívala para editarla libremente.`,
        );
      }
      await tx.categoriaPlantilla.deleteMany({ where: { plantillaId: id } });
      const editada = await tx.plantillaCalificacion.update({
        where: { id },
        data: { nombre, version: { increment: 1 }, categorias: { create: categorias.map((c, orden) => ({ ...c, orden })) } },
        include: INCLUIR,
      });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'plantilla.editada', recurso: 'plantilla_calificacion', recursoId: id, valorAnterior: resumen(actual), valorNuevo: resumen(editada), direccionIp: actor.direccionIp },
        tx,
      );
      return vista(editada);
    });
  }

  /** §18 punto 5: solo se activa si las categorías suman exactamente 100,00. */
  async activar(actor: Actor, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const actual = await bloquear(tx, id);
      if (actual.estado === 'activa') throw conflicto('ya-activa', 'La plantilla ya está activa.');
      const suma = sumarPuntos(actual.categorias.map((c) => c.puntos));
      if (!sumaEs100(actual.categorias.map((c) => c.puntos))) {
        throw conflicto('suma-distinta-de-100', `Las categorías suman ${formato(suma)} puntos; deben sumar exactamente 100,00 para activar la plantilla.`);
      }
      const activada = await tx.plantillaCalificacion.update({ where: { id }, data: { estado: 'activa' }, include: INCLUIR });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'plantilla.activada', recurso: 'plantilla_calificacion', recursoId: id, valorAnterior: { estado: 'inactiva' }, valorNuevo: { estado: 'activa' }, direccionIp: actor.direccionIp },
        tx,
      );
      return vista(activada);
    });
  }

  async desactivar(actor: Actor, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const actual = await bloquear(tx, id);
      if (actual.estado === 'inactiva') throw conflicto('ya-inactiva', 'La plantilla ya está inactiva.');
      const desactivada = await tx.plantillaCalificacion.update({ where: { id }, data: { estado: 'inactiva' }, include: INCLUIR });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'plantilla.desactivada', recurso: 'plantilla_calificacion', recursoId: id, valorAnterior: { estado: 'activa' }, valorNuevo: { estado: 'inactiva' }, direccionIp: actor.direccionIp },
        tx,
      );
      return vista(desactivada);
    });
  }
}

/** Lee la plantilla bloqueando su fila, para que activar y editar no se pisen. */
async function bloquear(tx: Prisma.TransactionClient, id: string): Promise<PlantillaConCategorias> {
  await tx.$queryRaw`SELECT 1 FROM plantillas_calificacion WHERE id = ${id} FOR UPDATE`;
  const plantilla = await tx.plantillaCalificacion.findUnique({ where: { id }, include: INCLUIR });
  if (!plantilla) throw noEncontrado('La plantilla no existe.');
  return plantilla;
}

function normalizar(dto: PlantillaCalificacionDto) {
  const nombre = textoObligatorio(dto.nombre);
  if (!nombre) throw solicitudIncorrecta('nombre-vacio', 'Escribe el nombre de la plantilla.');
  const categorias = dto.categorias.map((c) => ({ nombre: textoObligatorio(c.nombre), puntos: new Prisma.Decimal(String(c.puntos)) }));
  if (categorias.some((c) => !c.nombre)) throw solicitudIncorrecta('nombre-vacio', 'Escribe el nombre de cada categoría.');
  const repetidos = nombresRepetidos(categorias.map((c) => c.nombre));
  if (repetidos.length) throw solicitudIncorrecta('categoria-duplicada', `Hay categorías con el mismo nombre: ${repetidos.join(', ')}.`);
  return { nombre, categorias };
}

/** Formato de la API y los mensajes: puntos siempre con dos decimales. */
function formato(valor: Prisma.Decimal): string {
  return valor.toFixed(2);
}

function resumen(p: PlantillaConCategorias) {
  return {
    nombre: p.nombre,
    estado: p.estado,
    version: p.version,
    categorias: p.categorias.map((c) => ({ nombre: c.nombre, puntos: formato(c.puntos) })),
  };
}

function vista(p: PlantillaConCategorias) {
  return {
    id: p.id,
    nombre: p.nombre,
    estado: p.estado,
    version: p.version,
    totalPuntos: formato(sumarPuntos(p.categorias.map((c) => c.puntos))),
    categorias: p.categorias.map((c) => ({ id: c.id, nombre: c.nombre, puntos: formato(c.puntos), orden: c.orden })),
    creadoEn: p.creadoEn,
    actualizadoEn: p.actualizadoEn,
  };
}
