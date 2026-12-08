import { Injectable, Logger, NotFoundException, PayloadTooLargeException, BadRequestException, ConflictException } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { ArchivosService, type ArchivoPreparado, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { FORMATOS_LOGOTIPO } from '../archivos/validacion.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CONTRASTE_MINIMO, contrasteContraBlanco } from './contraste.js';
import type { ActualizarColoresDto, ActualizarDatosDto } from './dto.js';
import type { IdentidadDocumentos } from './identidad.js';
import { LOGOTIPO_TAMANO_MAXIMO, procesarLogotipo } from './logotipo.js';

const ID = 'institucion';

export interface Actor {
  id: string;
  direccionIp?: string | null;
}

export interface LogotipoVista {
  /** Relativa a la API; la `v` solo cambia cuando cambia el logotipo, así que la respuesta es inmutable. */
  url: string;
  ancho: number;
  alto: number;
  version: number;
}

/** Lo que ve cualquiera, sin sesión (D-363). */
export interface InstitucionPublica {
  version: number;
  nombre: string;
  unidad: string | null;
  contacto: { correo: string | null; telefono: string | null; direccion: string | null; sitioWeb: string | null };
  logotipo: LogotipoVista | null;
  /** #rrggbb o nulo (tema predeterminado, D-386). */
  colores: { principal: string | null; acento: string | null };
}

export interface InstitucionAdministracion extends InstitucionPublica {
  textoDocumentos: string | null;
  /** D-374: solo aviso; mientras sea `false` el frontend avisa, nada se bloquea. */
  informacionConfirmada: boolean;
  confirmadaEn: FechaHoraVista | null;
  actualizadoEn: FechaHoraVista;
  actualizadoPor: { nombre: string } | null;
}

export interface PasoConfiguracionInicial {
  clave: 'informacion' | 'facultades' | 'programas' | 'periodos' | 'plantillas';
  etiqueta: string;
  completo: boolean;
  /** Elementos que cuentan para el paso; `null` en la información institucional. */
  cantidad: number | null;
  ruta: string;
}

const CAMPOS_DATOS = [
  ['nombre', 'nombre'],
  ['unidad', 'unidad'],
  ['correo', 'correoContacto'],
  ['telefono', 'telefonoContacto'],
  ['direccion', 'direccion'],
  ['sitioWeb', 'sitioWeb'],
  ['textoDocumentos', 'textoDocumentos'],
] as const;

type Fila = Prisma.ConfiguracionInstitucionalGetPayload<{
  include: { actualizadoPor: { select: { nombres: true; apellidos: true } }; logotipo: true; logotipoOriginal: true };
}>;

const INCLUIR = {
  actualizadoPor: { select: { nombres: true, apellidos: true } },
  logotipo: true,
  logotipoOriginal: true,
} as const;

const obsoleta = () =>
  new ConflictException({ error: 'version-obsoleta', mensaje: 'Otro administrador cambió la configuración. Recarga para ver la versión actual.' });

async function aBuffer(flujo: Readable): Promise<Buffer> {
  const partes: Buffer[] = [];
  for await (const parte of flujo) partes.push(Buffer.isBuffer(parte) ? parte : Buffer.from(parte as string));
  return Buffer.concat(partes);
}

/**
 * Configuración institucional (§3, §18; D-360…D-377): fila única con versión. Los colores (§3.3, D-368, D-386) se guardan aparte de los datos. El historial vive en la auditoría y los logotipos anteriores se conservan como archivos (D-361, §15.6).
 */
@Injectable()
export class InstitucionService {
  private readonly logger = new Logger(InstitucionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
  ) {}

  /** Sin caché en memoria: es una lectura por clave primaria y así la «aplicación inmediata» vale con varias instancias. */
  private async fila(): Promise<Fila> {
    return this.prisma.configuracionInstitucional.findUniqueOrThrow({ where: { id: ID }, include: INCLUIR });
  }

  private logotipo(f: Fila): LogotipoVista | null {
    if (!f.logotipoId || !f.logotipoAncho || !f.logotipoAlto) return null;
    return { url: `/institucion/logotipo?v=${f.logotipoVersion}`, ancho: f.logotipoAncho, alto: f.logotipoAlto, version: f.logotipoVersion };
  }

  private vistaPublica(f: Fila): InstitucionPublica {
    return {
      version: f.version,
      nombre: f.nombre,
      unidad: f.unidad,
      contacto: { correo: f.correoContacto, telefono: f.telefonoContacto, direccion: f.direccion, sitioWeb: f.sitioWeb },
      logotipo: this.logotipo(f),
      colores: { principal: f.colorPrincipal, acento: f.colorAcento },
    };
  }

  private vistaAdministracion(f: Fila): InstitucionAdministracion {
    return {
      ...this.vistaPublica(f),
      textoDocumentos: f.textoDocumentos,
      informacionConfirmada: f.confirmadaEn !== null,
      confirmadaEn: f.confirmadaEn ? fechaHoraVista(f.confirmadaEn) : null,
      actualizadoEn: fechaHoraVista(f.actualizadoEn),
      actualizadoPor: f.actualizadoPor ? { nombre: `${f.actualizadoPor.nombres} ${f.actualizadoPor.apellidos}` } : null,
    };
  }

  async publica(): Promise<InstitucionPublica> {
    return this.vistaPublica(await this.fila());
  }

  async administracion(): Promise<InstitucionAdministracion> {
    return this.vistaAdministracion(await this.fila());
  }

  /** Para cualquier persona con sesión: el frontend avisa si falta confirmar la información (D-374, sin bloqueo). */
  async estado(): Promise<{ informacionConfirmada: boolean }> {
    const f = await this.prisma.configuracionInstitucional.findUniqueOrThrow({ where: { id: ID }, select: { confirmadaEn: true } });
    return { informacionConfirmada: f.confirmadaEn !== null };
  }

  /** Reemplaza los datos (§3.1). Sin cambios y ya confirmada: 200 sin evento ni nueva versión (D-372). */
  async actualizarDatos(actor: Actor, dto: ActualizarDatosDto): Promise<InstitucionAdministracion> {
    const actual = await this.fila();
    if (actual.version !== dto.version) throw obsoleta();

    const anterior: Record<string, string | boolean | null> = {};
    const nuevo: Record<string, string | boolean | null> = {};
    const datos: Record<string, string | null> = {};
    for (const [campoDto, campoFila] of CAMPOS_DATOS) {
      const valor = (dto[campoDto] ?? null) as string | null;
      datos[campoFila] = valor;
      if (valor !== actual[campoFila]) {
        anterior[campoDto] = actual[campoFila];
        nuevo[campoDto] = valor;
      }
    }
    const primeraConfirmacion = actual.confirmadaEn === null;
    if (primeraConfirmacion) {
      anterior.informacionConfirmada = false;
      nuevo.informacionConfirmada = true;
    }
    if (!Object.keys(nuevo).length) return this.vistaAdministracion(actual);

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.configuracionInstitucional.updateMany({
        where: { id: ID, version: dto.version },
        data: { ...datos, version: { increment: 1 }, actualizadoPorId: actor.id, actualizadoEn: new Date(), ...(primeraConfirmacion ? { confirmadaEn: new Date() } : {}) },
      });
      if (count === 0) throw obsoleta();
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'institucion.datos_actualizados', recurso: 'configuracion_institucional', recursoId: ID, valorAnterior: anterior, valorNuevo: nuevo, direccionIp: actor.direccionIp },
        tx,
      );
    });
    return this.administracion();
  }

  /**
   * Guarda o restablece los colores (D-386). Reemplazo completo: un color ausente vuelve al tema. El color principal debe dar al menos 4,5:1
   * frente al texto blanco de los botones. Sin cambios: 200 sin evento ni nueva versión (D-372).
   */
  async actualizarColores(actor: Actor, dto: ActualizarColoresDto): Promise<InstitucionAdministracion> {
    const principal = dto.colorPrincipal ?? null;
    const acento = dto.colorAcento ?? null;
    if (principal) {
      const razon = contrasteContraBlanco(principal);
      if (razon < CONTRASTE_MINIMO) {
        throw new BadRequestException({
          error: 'contraste-insuficiente',
          mensaje: `El color principal no tiene contraste suficiente con el texto blanco de los botones (${razon.toFixed(1).replace('.', ',')}:1; se necesita al menos 4,5:1). Elige un color más oscuro.`,
        });
      }
    }
    const actual = await this.fila();
    if (actual.version !== dto.version) throw obsoleta();
    const anterior: Record<string, string | null> = {};
    const nuevo: Record<string, string | null> = {};
    if (principal !== actual.colorPrincipal) {
      anterior.colorPrincipal = actual.colorPrincipal;
      nuevo.colorPrincipal = principal;
    }
    if (acento !== actual.colorAcento) {
      anterior.colorAcento = actual.colorAcento;
      nuevo.colorAcento = acento;
    }
    if (!Object.keys(nuevo).length) return this.vistaAdministracion(actual);
    const restaurado = principal === null && acento === null;

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.configuracionInstitucional.updateMany({
        where: { id: ID, version: dto.version },
        data: { colorPrincipal: principal, colorAcento: acento, version: { increment: 1 }, actualizadoPorId: actor.id, actualizadoEn: new Date() },
      });
      if (count === 0) throw obsoleta();
      await this.auditoria.registrar(
        { actorId: actor.id, accion: restaurado ? 'institucion.tema_restaurado' : 'institucion.tema_actualizado', recurso: 'configuracion_institucional', recursoId: ID, valorAnterior: anterior, valorNuevo: nuevo, direccionIp: actor.direccionIp },
        tx,
      );
    });
    return this.administracion();
  }

  private descripcion(f: Fila): Prisma.InputJsonValue | undefined {
    if (!f.logotipo || !f.logotipoOriginal) return undefined;
    return {
      archivoId: f.logotipo.id,
      originalId: f.logotipoOriginal.id,
      nombre: f.logotipoOriginal.nombreOriginal,
      formato: f.logotipoOriginal.formato,
      ancho: f.logotipoAncho,
      alto: f.logotipoAlto,
      checksum: f.logotipo.checksum,
    };
  }

  /**
   * Sube el logotipo (§3.2): tamaño → formato, firma, MIME y antivirus (con ClamAV caído no cambia nada) → lista blanca del SVG y conversión a
   * PNG ≤ 512×512 → una transacción con los dos archivos, la fila y la auditoría. Si algo falla se descartan los archivos escritos.
   */
  async subirLogotipo(actor: Actor, version: number, archivo: ArchivoRecibido | undefined): Promise<InstitucionAdministracion> {
    if (archivo && archivo.size > LOGOTIPO_TAMANO_MAXIMO) {
      throw new PayloadTooLargeException({ error: 'archivo-grande', mensaje: 'El logotipo supera el tamaño máximo de 2 MB.' });
    }
    const actual = await this.fila();
    if (actual.version !== version) throw obsoleta();

    const original = await this.archivos.preparar(archivo, actor.id, actor.direccionIp, FORMATOS_LOGOTIPO);
    const escritos: ArchivoPreparado[] = [original];
    try {
      const contenido = archivo!.buffer!;
      const procesado = await procesarLogotipo(contenido);
      const derivado = await this.archivos.guardarGenerado(procesado.png, 'logotipo.png', 'image/png');
      escritos.push(derivado);
      await this.prisma.$transaction(async (tx) => {
        const creadoOriginal = await tx.archivo.create({ data: { ...original, subidoPorId: actor.id }, select: { id: true } });
        const creadoDerivado = await tx.archivo.create({ data: { ...derivado, subidoPorId: actor.id }, select: { id: true } });
        const { count } = await tx.configuracionInstitucional.updateMany({
          where: { id: ID, version },
          data: {
            logotipoId: creadoDerivado.id,
            logotipoOriginalId: creadoOriginal.id,
            logotipoAncho: procesado.ancho,
            logotipoAlto: procesado.alto,
            logotipoVersion: { increment: 1 },
            version: { increment: 1 },
            actualizadoPorId: actor.id,
            actualizadoEn: new Date(),
          },
        });
        if (count === 0) throw obsoleta();
        const previo = this.descripcion(actual);
        await this.auditoria.registrar(
          {
            actorId: actor.id,
            accion: 'institucion.logotipo_actualizado',
            recurso: 'configuracion_institucional',
            recursoId: ID,
            ...(previo ? { valorAnterior: previo } : {}),
            valorNuevo: {
              archivoId: creadoDerivado.id,
              originalId: creadoOriginal.id,
              nombre: original.nombreOriginal,
              formato: original.formato,
              ancho: procesado.ancho,
              alto: procesado.alto,
              checksum: derivado.checksum,
            },
            direccionIp: actor.direccionIp,
          },
          tx,
        );
      });
    } catch (e) {
      await Promise.all(escritos.map((a) => this.archivos.descartar(a.claveAlmacenamiento)));
      throw e;
    }
    return this.administracion();
  }

  /** Vuelve al icono predeterminado (D-367). Los archivos se conservan (§15.6). */
  async retirarLogotipo(actor: Actor, version: number): Promise<InstitucionAdministracion> {
    const actual = await this.fila();
    if (actual.version !== version) throw obsoleta();
    if (!actual.logotipoId) throw new BadRequestException({ error: 'sin-logotipo', mensaje: 'No hay un logotipo que retirar.' });
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.configuracionInstitucional.updateMany({
        where: { id: ID, version },
        data: {
          logotipoId: null,
          logotipoOriginalId: null,
          logotipoAncho: null,
          logotipoAlto: null,
          logotipoVersion: { increment: 1 },
          version: { increment: 1 },
          actualizadoPorId: actor.id,
          actualizadoEn: new Date(),
        },
      });
      if (count === 0) throw obsoleta();
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'institucion.logotipo_retirado',
          recurso: 'configuracion_institucional',
          recursoId: ID,
          valorAnterior: this.descripcion(actual) ?? { logotipo: null },
          valorNuevo: { logotipo: null },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.administracion();
  }

  /** PNG derivado vigente (D-365). Solo el archivo referenciado por la fila, nunca un `Archivo` por id; una versión vieja es 404. */
  async abrirLogotipo(v: number): Promise<{ contenido: Readable; tamano: number }> {
    const f = await this.fila();
    if (!f.logotipo || f.logotipoVersion !== v) throw new NotFoundException({ error: 'no-encontrado', mensaje: 'El logotipo no existe.' });
    // Recurso público (D-314): sin auditoría de descarga.
    const contenido = await this.archivos.abrir(f.logotipo, { actorId: '', auditar: false, contexto: {} });
    return { contenido, tamano: f.logotipo.tamano };
  }

  /** Identidad para el comprobante y los reportes (D-370): una lectura por documento. El logotipo ausente o ilegible no impide el documento. */
  async identidadParaDocumentos(): Promise<IdentidadDocumentos | undefined> {
    try {
      const f = await this.fila();
      let logotipoPng: Buffer | null = null;
      if (f.logotipo) {
        try {
          logotipoPng = await aBuffer(await this.archivos.abrir(f.logotipo, { actorId: '', auditar: false, contexto: {} }));
        } catch (e) {
          this.logger.warn(`No se pudo leer el logotipo para el documento: ${String(e)}`);
        }
      }
      return { nombre: f.nombre, unidad: f.unidad, textoDocumentos: f.textoDocumentos, logotipoPng };
    } catch (e) {
      // Un fallo de la identidad nunca debe impedir el comprobante ni la exportación (D-370): se generan sin ella.
      this.logger.warn(`No se pudo leer la identidad institucional; el documento se genera sin ella: ${String(e)}`);
      return undefined;
    }
  }

  /** Lista de comprobación de §18 (D-373): el estado se calcula, no se guarda. No bloquea nada. */
  async configuracionInicial(): Promise<{ completo: boolean; pasos: PasoConfiguracionInicial[] }> {
    const [confirmada, facultades, programas, periodos, plantillas] = await Promise.all([
      this.estado(),
      this.prisma.facultad.count({ where: { estado: 'activo' } }),
      this.prisma.programa.count({ where: { estado: 'activo' } }),
      this.prisma.periodoAcademico.count(),
      this.prisma.plantillaCalificacion.count({ where: { estado: 'activa' } }),
    ]);
    const pasos: PasoConfiguracionInicial[] = [
      { clave: 'informacion', etiqueta: 'Información institucional', completo: confirmada.informacionConfirmada, cantidad: null, ruta: '/configuracion' },
      { clave: 'facultades', etiqueta: 'Facultades', completo: facultades > 0, cantidad: facultades, ruta: '/facultades' },
      { clave: 'programas', etiqueta: 'Programas', completo: programas > 0, cantidad: programas, ruta: '/programas' },
      { clave: 'periodos', etiqueta: 'Períodos académicos', completo: periodos > 0, cantidad: periodos, ruta: '/periodos' },
      { clave: 'plantillas', etiqueta: 'Plantillas de calificación', completo: plantillas > 0, cantidad: plantillas, ruta: '/calificaciones' },
    ];
    return { completo: pasos.every((p) => p.completo), pasos };
  }
}
