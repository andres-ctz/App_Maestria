import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditoriaService } from '../../auditoria/auditoria.service.js';
import { zonaInstitucional } from '../../comun/zona-horaria.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { Actor } from '../usuarios.service.js';
import type { ActualizarPerfilDto, ContactoEmergenciaDto } from './mi-cuenta.dto.js';

/** Máximo de contactos de emergencia por persona (D-425). */
export const MAXIMO_CONTACTOS = 3;

export interface ContactoVista {
  id: string;
  nombre: string;
  parentesco: string | null;
  telefono: string;
  correo: string | null;
}

export interface MiCuentaVista {
  usuario: {
    id: string;
    nombres: string;
    apellidos: string;
    tipoIdentificacion: string;
    numeroIdentificacion: string;
    correo: string;
    telefono: string;
    fechaNacimiento: string | null;
    direccion: string | null;
    protegida: boolean;
  };
  contactos: ContactoVista[];
}

const seleccionContacto = { id: true, nombre: true, parentesco: true, telefono: true, correo: true } as const;

function textoOpcional(valor: string | null | undefined): string | null {
  const limpio = valor?.trim();
  return limpio ? limpio : null;
}

function solicitudIncorrecta(error: string, mensaje: string): BadRequestException {
  return new BadRequestException({ error, mensaje });
}

/** Fecha de hoy (AAAA-MM-DD) en la zona institucional. */
function hoyEnZona(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zonaInstitucional() }).format(new Date());
}

function fechaNacimiento(valor: string): Date {
  const fecha = new Date(`${valor}T00:00:00Z`);
  if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) {
    throw solicitudIncorrecta('fecha-invalida', 'La fecha de nacimiento no es una fecha válida.');
  }
  if (valor > hoyEnZona()) throw solicitudIncorrecta('fecha-futura', 'La fecha de nacimiento no puede ser futura.');
  return fecha;
}

/**
 * «Mi perfil» (D-425, §2.3, §2.7): la propia persona edita teléfono, fecha de nacimiento, dirección y contactos de emergencia.
 * El usuario siempre sale de la sesión. La auditoría guarda solo los nombres de los campos cambiados, nunca sus valores.
 */
@Injectable()
export class MiCuentaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async obtener(usuarioId: string): Promise<MiCuentaVista> {
    const u = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: {
        id: true,
        nombres: true,
        apellidos: true,
        tipoIdentificacion: true,
        numeroIdentificacion: true,
        correo: true,
        telefono: true,
        fechaNacimiento: true,
        direccion: true,
        protegida: true,
        contactosEmergencia: { select: seleccionContacto, orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!u) throw new NotFoundException({ error: 'no-encontrado', mensaje: 'No se encontró la cuenta.' });
    const { contactosEmergencia, fechaNacimiento: nacimiento, ...resto } = u;
    return { usuario: { ...resto, fechaNacimiento: nacimiento?.toISOString().slice(0, 10) ?? null }, contactos: contactosEmergencia };
  }

  async actualizarPerfil(actor: Actor, dto: ActualizarPerfilDto): Promise<MiCuentaVista> {
    const telefono = dto.telefono.trim();
    const nacimiento = dto.fechaNacimiento === null ? null : fechaNacimiento(dto.fechaNacimiento);
    const direccion = textoOpcional(dto.direccion);

    await this.prisma.$transaction(async (tx) => {
      const actual = await tx.usuario.findUnique({ where: { id: actor.id }, select: { telefono: true, fechaNacimiento: true, direccion: true } });
      if (!actual) throw new NotFoundException({ error: 'no-encontrado', mensaje: 'No se encontró la cuenta.' });
      const campos: string[] = [];
      if (actual.telefono !== telefono) campos.push('telefono');
      if ((actual.fechaNacimiento?.getTime() ?? null) !== (nacimiento?.getTime() ?? null)) campos.push('fechaNacimiento');
      if (actual.direccion !== direccion) campos.push('direccion');
      if (campos.length === 0) return;
      await tx.usuario.update({ where: { id: actor.id }, data: { telefono, fechaNacimiento: nacimiento, direccion } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'usuario.perfil_actualizado', recurso: 'usuario', recursoId: actor.id, valorNuevo: { campos }, direccionIp: actor.direccionIp },
        tx,
      );
    });
    return this.obtener(actor.id);
  }

  async crearContacto(actor: Actor, dto: ContactoEmergenciaDto): Promise<ContactoVista> {
    const datos = this.datosContacto(dto);
    return this.prisma.$transaction(async (tx) => {
      // Se bloquea la cuenta para que dos altas simultáneas no superen el máximo.
      await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${actor.id} FOR UPDATE`;
      if ((await tx.contactoEmergencia.count({ where: { usuarioId: actor.id } })) >= MAXIMO_CONTACTOS) {
        throw new ConflictException({ error: 'maximo-contactos', mensaje: `Puedes registrar hasta ${MAXIMO_CONTACTOS} contactos de emergencia.` });
      }
      const contacto = await tx.contactoEmergencia.create({ data: { usuarioId: actor.id, ...datos }, select: seleccionContacto });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'usuario.contacto_emergencia_creado',
          recurso: 'usuario',
          recursoId: actor.id,
          valorNuevo: { contactoId: contacto.id },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return contacto;
    });
  }

  async actualizarContacto(actor: Actor, id: string, dto: ContactoEmergenciaDto): Promise<ContactoVista> {
    const datos = this.datosContacto(dto);
    return this.prisma.$transaction(async (tx) => {
      const actual = await tx.contactoEmergencia.findFirst({ where: { id, usuarioId: actor.id }, select: seleccionContacto });
      if (!actual) throw this.contactoNoEncontrado();
      const campos = (Object.keys(datos) as (keyof typeof datos)[]).filter((c) => actual[c] !== datos[c]);
      if (campos.length === 0) return actual;
      const contacto = await tx.contactoEmergencia.update({ where: { id }, data: datos, select: seleccionContacto });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'usuario.contacto_emergencia_actualizado',
          recurso: 'usuario',
          recursoId: actor.id,
          valorNuevo: { contactoId: id, campos },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return contacto;
    });
  }

  async quitarContacto(actor: Actor, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const borrados = await tx.contactoEmergencia.deleteMany({ where: { id, usuarioId: actor.id } });
      if (borrados.count === 0) throw this.contactoNoEncontrado();
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'usuario.contacto_emergencia_quitado',
          recurso: 'usuario',
          recursoId: actor.id,
          valorAnterior: { contactoId: id },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
  }

  private datosContacto(dto: ContactoEmergenciaDto) {
    const nombre = dto.nombre.trim().replace(/\s+/g, ' ');
    if (!nombre) throw solicitudIncorrecta('datos-incompletos', 'Escribe el nombre del contacto.');
    return {
      nombre,
      parentesco: textoOpcional(dto.parentesco),
      telefono: dto.telefono.trim(),
      correo: textoOpcional(dto.correo)?.toLowerCase() ?? null,
    };
  }

  private contactoNoEncontrado(): NotFoundException {
    return new NotFoundException({ error: 'no-encontrado', mensaje: 'No se encontró el contacto de emergencia.' });
  }
}
