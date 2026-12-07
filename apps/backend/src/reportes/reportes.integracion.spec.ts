import { randomBytes, randomInt } from 'node:crypto';
import ExcelJS from 'exceljs';
import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { CalculoCalificacionesService } from '../calificaciones/calculo.service.js';
import { EstadisticasEvaluacionService } from '../evaluaciones/estadisticas.service.js';
import { EvaluacionesService } from '../evaluaciones/evaluaciones.service.js';
import { IndicadoresService } from '../seguimiento/indicadores.service.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FiltroReporteDto } from './dto.js';
import { ReportesService } from './reportes.service.js';
import type { FilaReporte, Quien } from './tipos.js';

/**
 * Reportes de admisión (módulo 17, fases A y B) contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- reportes.integracion
 * Dos programas ficticios (A y B); la coordinadora de la siembra solo coordina A. Todo se borra al terminar.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Reportes de admisión (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let reportes: ReportesService;
  let adminId: string;
  let coordId: string;
  let admin: Quien;
  let coord: Quien;
  const sufijo = randomBytes(4).toString('hex');
  const ids = { facultad: '', periodo: '', a: '', b: '', asignacion: '', a1: '', a2: '', b1: '', tipoDoc1: '', tipoDoc2: '', reqA1: '', reqA2: '', reqB1: '' };
  const creados = { usuarios: [] as string[], postulaciones: [] as string[], archivos: [] as string[], matriculas: [] as string[] };
  const p: Record<string, string> = {};
  const u: Record<string, string> = {};
  const ofertas: Record<string, string> = {};
  const CEDULAS: string[] = [];
  const nombreA1 = `Convocatoria A1 ${sufijo}`;

  const filtro = (datos: Partial<FiltroReporteDto> = {}) => Object.assign(new FiltroReporteDto(), datos);
  const consultar = (tipo: Parameters<ReportesService['consultar']>[0], datos: Partial<FiltroReporteDto>, quien: Quien = admin) => reportes.consultar(tipo, filtro(datos), quien);
  const todas = async (tipo: Parameters<ReportesService['consultar']>[0], datos: Partial<FiltroReporteDto>, quien: Quien = admin): Promise<FilaReporte[]> => (await consultar(tipo, { ...datos, tamano: 100 }, quien)).filas;
  const apellidos = (filas: FilaReporte[]) => filas.map((f) => f.apellidos);

  async function usuario(clave: string): Promise<string> {
    const cedula = `99${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;
    CEDULAS.push(cedula);
    const fila = await prisma.usuario.create({
      data: { tipoIdentificacion: 'cedula', numeroIdentificacion: cedula, nombres: `Nombre${clave}`, apellidos: `Reporte ${clave} ${sufijo}`, correo: `rep-${clave.toLowerCase()}-${sufijo}@correo.example`, telefono: '+593990000077' },
      select: { id: true },
    });
    creados.usuarios.push(fila.id);
    u[clave] = fila.id;
    return fila.id;
  }

  async function postulacion(clave: string, convocatoriaId: string, estado: Parameters<typeof prisma.postulacion.create>[0]['data']['estado'], extra: { enviadaEn?: Date; validadaEn?: Date } = {}) {
    const postulanteId = await usuario(clave);
    const fila = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId, estado, datosEnviados: {}, enviadaEn: estado === 'borrador' ? null : (extra.enviadaEn ?? new Date('2026-11-10T15:00:00Z')), validadaEn: extra.validadaEn },
      select: { id: true },
    });
    creados.postulaciones.push(fila.id);
    p[clave] = fila.id;
    return fila.id;
  }

  const historial = (postulacionId: string, estadoNuevo: 'admitida' | 'no_admitida' | 'lista_espera', creadoEn: Date, actorId: string | null) =>
    prisma.historialPostulacion.create({ data: { postulacionId, estadoNuevo, actorId, creadoEn } });

  async function archivo(nombre: string): Promise<string> {
    const fila = await prisma.archivo.create({
      data: { claveAlmacenamiento: `rep-${sufijo}-${nombre}`, nombreOriginal: `${nombre}.pdf`, tamano: 10, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: adminId },
      select: { id: true },
    });
    creados.archivos.push(fila.id);
    return fila.id;
  }

  async function matricula(clave: string, estado: 'vigente' | 'retirada', convocatoriaId: string) {
    const cupo = await prisma.asignacionCupo.findFirstOrThrow({ where: { postulacionId: p[clave], liberadaEn: null }, select: { id: true } });
    const m = await prisma.matricula.create({
      data: {
        codigo: `ZR${randomBytes(7).toString('hex').toUpperCase()}`,
        postulacionId: p[clave]!,
        convocatoriaId,
        estudianteId: u[clave]!,
        asignacionCupoId: cupo.id,
        estado,
        matriculadaEn: new Date('2026-12-01T20:00:00Z'),
        responsableId: adminId,
        comprobanteId: await archivo(`comprobante-${clave}`),
        retiradaEn: estado === 'retirada' ? new Date('2026-12-03T15:00:00Z') : null,
        motivoRetiro: estado === 'retirada' ? 'Motivo libre que no debe salir' : null,
        retiradaPorId: estado === 'retirada' ? adminId : null,
      },
      select: { id: true },
    });
    creados.matriculas.push(m.id);
  }

  beforeAll(async () => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    const calculo = new CalculoCalificacionesService(prisma);
    reportes = new ReportesService(prisma, calculo, new IndicadoresService(prisma, calculo), new EstadisticasEvaluacionService(prisma, new EvaluacionesService(prisma, new AuditoriaService(prisma))), new AuditoriaService(prisma));
    const programasSvc = new ProgramasService(prisma, new AuditoriaService(prisma));
    adminId = (await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } })).id;
    coordId = (await prisma.usuario.findFirstOrThrow({ where: { correo: 'mherrera@posgrado.example' }, select: { id: true } })).id;

    ids.facultad = (await prisma.facultad.create({ data: { codigo: `ZR${sufijo}`, nombre: `Facultad de reportes ${sufijo}` }, select: { id: true } })).id;
    ids.periodo = (await prisma.periodoAcademico.create({ data: { codigo: `ZR${sufijo}`, nombre: 'Período de reportes', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') }, select: { id: true } })).id;
    const programa = async (codigo: string, extra: object = {}) =>
      (await prisma.programa.create({ data: { codigo, nombre: `Programa ${codigo}`, facultadId: ids.facultad, modalidad: 'virtual', ...extra }, select: { id: true } })).id;
    ids.a = await programa(`ZRA${sufijo}`, { duracionValor: 12, duracionUnidad: 'meses' });
    ids.b = await programa(`ZRB${sufijo}`);
    for (const programaId of [ids.a, ids.b]) await prisma.programaPeriodo.create({ data: { programaId, periodoId: ids.periodo } });
    ids.asignacion = (await prisma.asignacionCoordinador.create({ data: { coordinadorId: coordId, programaId: ids.a, asignadoPorId: adminId }, select: { id: true } })).id;

    const convocatoria = async (programaId: string, nombre: string, estado: 'en_curso' | 'abierta', cupos: number, apertura: string) =>
      (
        await prisma.convocatoria.create({
          data: { nombre, programaId, periodoId: ids.periodo, cupos, estado, aperturaPostulaciones: new Date(`${apertura}T00:00:00Z`), cierrePostulaciones: new Date('2026-11-20T00:00:00Z'), fechaInicio: new Date('2026-12-01T00:00:00Z'), fechaFin: new Date('2027-07-01T00:00:00Z') },
          select: { id: true },
        })
      ).id;
    ids.a1 = await convocatoria(ids.a, nombreA1, 'en_curso', 3, '2026-11-01');
    ids.a2 = await convocatoria(ids.a, `Convocatoria A2 ${sufijo}`, 'abierta', 2, '2026-10-01');
    ids.b1 = await convocatoria(ids.b, `Convocatoria B1 ${sufijo}`, 'en_curso', 2, '2026-11-01');

    ids.tipoDoc1 = (await prisma.tipoDocumento.create({ data: { codigo: `ZR1${sufijo}`, nombre: `Cédula ${sufijo}` }, select: { id: true } })).id;
    ids.tipoDoc2 = (await prisma.tipoDocumento.create({ data: { codigo: `ZR2${sufijo}`, nombre: `Título ${sufijo}` }, select: { id: true } })).id;
    const requisito = async (convocatoriaId: string, tipoDocumentoId: string, orden: number, obligatorio = true) =>
      (await prisma.requisitoConvocatoria.create({ data: { convocatoriaId, tipoDocumentoId, orden, obligatorio }, select: { id: true } })).id;
    ids.reqA1 = await requisito(ids.a1, ids.tipoDoc1, 1);
    ids.reqA2 = await requisito(ids.a1, ids.tipoDoc2, 2);
    ids.reqB1 = await requisito(ids.b1, ids.tipoDoc1, 1);

    // Convocatoria A1 (programa A): borrador (excluido), recibida, en revisión con documentos, admitida con cupo directo y matrícula, y dos en lista de espera.
    await postulacion('Borrador', ids.a1, 'borrador');
    // 05/11 23:30 en Guayaquil = 06/11 04:30 UTC: el borde del día.
    await postulacion('Recibida', ids.a1, 'recibida', { enviadaEn: new Date('2026-11-06T04:30:00Z') });
    await postulacion('Revision', ids.a1, 'en_revision', { enviadaEn: new Date('2026-11-07T15:00:00Z') });
    await postulacion('Admitida', ids.a1, 'admitida', { enviadaEn: new Date('2026-11-08T15:00:00Z'), validadaEn: new Date('2026-11-09T15:00:00Z') });
    await postulacion('Espera1', ids.a1, 'lista_espera', { enviadaEn: new Date('2026-11-08T16:00:00Z'), validadaEn: new Date('2026-11-09T10:00:00Z') });
    await postulacion('Espera2', ids.a1, 'lista_espera', { enviadaEn: new Date('2026-11-08T17:00:00Z'), validadaEn: new Date('2026-11-09T11:00:00Z') });
    await postulacion('NoAdmitida', ids.a2, 'no_admitida', { enviadaEn: new Date('2026-11-09T15:00:00Z') });
    // Convocatoria B1 (programa B).
    await postulacion('BAdmitida', ids.b1, 'admitida', { enviadaEn: new Date('2026-11-08T15:00:00Z'), validadaEn: new Date('2026-11-09T15:00:00Z') });
    await postulacion('BEspera', ids.b1, 'lista_espera', { enviadaEn: new Date('2026-11-08T15:00:00Z'), validadaEn: new Date('2026-11-09T12:00:00Z') });
    await postulacion('BRecibida', ids.b1, 'recibida', { enviadaEn: new Date('2026-11-08T15:00:00Z') });

    // Documentos de «Revision»: la cédula con archivo pendiente y el título rechazado con archivo.
    const d1 = await prisma.documentoPostulacion.create({ data: { postulacionId: p.Revision!, requisitoId: ids.reqA1, estado: 'pendiente' }, select: { id: true } });
    await prisma.archivoDocumento.create({ data: { documentoId: d1.id, archivoId: await archivo('cedula-rev') } });
    const d2 = await prisma.documentoPostulacion.create({ data: { postulacionId: p.Revision!, requisitoId: ids.reqA2, estado: 'rechazado' }, select: { id: true } });
    await prisma.archivoDocumento.create({ data: { documentoId: d2.id, archivoId: await archivo('titulo-rev') } });
    await prisma.revisionDocumento.create({ data: { documentoId: d2.id, resultado: 'rechazado', observacion: 'Ilegible (texto interno)', revisorId: adminId, creadoEn: new Date('2026-11-12T15:00:00Z') } });
    // «Recibida» aprobó la cédula y no tiene el título: solo el título queda pendiente.
    const d3 = await prisma.documentoPostulacion.create({ data: { postulacionId: p.Recibida!, requisitoId: ids.reqA1, estado: 'aprobado' }, select: { id: true } });
    await prisma.archivoDocumento.create({ data: { documentoId: d3.id, archivoId: await archivo('cedula-rec') } });

    // Admisiones: historial con responsable; la admitida con cupo directo; la de B con cupo por oferta.
    await historial(p.Admitida!, 'admitida', new Date('2026-11-10T15:00:00Z'), adminId);
    await historial(p.Espera1!, 'lista_espera', new Date('2026-11-10T16:00:00Z'), adminId);
    await historial(p.Espera2!, 'lista_espera', new Date('2026-11-11T16:00:00Z'), adminId);
    await historial(p.NoAdmitida!, 'no_admitida', new Date('2026-11-10T17:00:00Z'), null);
    await historial(p.BAdmitida!, 'admitida', new Date('2026-11-10T18:00:00Z'), adminId);
    await historial(p.BEspera!, 'lista_espera', new Date('2026-11-10T19:00:00Z'), adminId);
    await prisma.asignacionCupo.create({ data: { convocatoriaId: ids.a1, postulacionId: p.Admitida!, asignadoPorId: adminId } });
    const ofertaB = await prisma.ofertaVacante.create({
      data: { postulacionId: p.BAdmitida!, convocatoriaId: ids.b1, creadaPorId: adminId, enviadaEn: new Date('2026-11-20T15:00:00Z'), fechaLimite: new Date('2026-11-30T05:00:00Z'), estado: 'aceptada', respondidaEn: new Date('2026-11-29T15:00:00Z') },
      select: { id: true },
    });
    await prisma.asignacionCupo.create({ data: { convocatoriaId: ids.b1, postulacionId: p.BAdmitida!, ofertaId: ofertaB.id, asignadoPorId: adminId } });
    // Ofertas de la lista de espera de A1: Espera1 tiene una rechazada y una pendiente ya caducada (se muestra «Vencida» sin escribir);
    // Espera2 tiene una pendiente vigente que reserva un cupo.
    const oferta = async (clave: string, convocatoriaId: string, postulacionId: string, estado: 'pendiente' | 'rechazada' | 'vencida', fechaLimite: Date, enviadaEn: Date) => {
      ofertas[clave] = (await prisma.ofertaVacante.create({ data: { postulacionId, convocatoriaId, creadaPorId: adminId, estado, fechaLimite, enviadaEn, respondidaEn: estado === 'rechazada' ? new Date('2026-11-16T15:00:00Z') : null }, select: { id: true } })).id;
    };
    await oferta('rechazada', ids.a1, p.Espera1!, 'rechazada', new Date('2026-11-20T05:00:00Z'), new Date('2026-11-15T15:00:00Z'));
    await oferta('caducada', ids.a1, p.Espera1!, 'pendiente', new Date('2026-12-01T05:00:00Z'), new Date('2026-11-25T15:00:00Z'));
    await oferta('vigente', ids.a1, p.Espera2!, 'pendiente', new Date('2099-01-02T05:00:00Z'), new Date('2026-12-05T15:00:00Z'));

    await matricula('Admitida', 'vigente', ids.a1);
    await matricula('BAdmitida', 'retirada', ids.b1);

    admin = { tipo: 'admin' };
    coord = { tipo: 'coordinador', programas: await programasSvc.programasDeCoordinador(coordId) };
  });

  afterAll(async () => {
    if (!prisma) return;
    const convs = { in: [ids.a1, ids.a2, ids.b1] };
    await prisma.matricula.deleteMany({ where: { id: { in: creados.matriculas } } });
    await prisma.archivoDocumento.deleteMany({ where: { documento: { postulacionId: { in: creados.postulaciones } } } });
    await prisma.revisionDocumento.deleteMany({ where: { documento: { postulacionId: { in: creados.postulaciones } } } });
    await prisma.documentoPostulacion.deleteMany({ where: { postulacionId: { in: creados.postulaciones } } });
    await prisma.archivo.deleteMany({ where: { id: { in: creados.archivos } } });
    await prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: convs } });
    await prisma.ofertaVacante.deleteMany({ where: { convocatoriaId: convs } });
    // Solo se elimina una postulación en Borrador (D-030): se devuelve a Borrador antes de borrarla (el historial cae en cascada).
    await prisma.postulacion.updateMany({ where: { id: { in: creados.postulaciones } }, data: { estado: 'borrador' } });
    await prisma.postulacion.deleteMany({ where: { id: { in: creados.postulaciones } } });
    await prisma.requisitoConvocatoria.deleteMany({ where: { convocatoriaId: convs } });
    await prisma.convocatoria.deleteMany({ where: { id: convs } });
    await prisma.tipoDocumento.deleteMany({ where: { id: { in: [ids.tipoDoc1, ids.tipoDoc2] } } });
    await prisma.usuario.deleteMany({ where: { id: { in: creados.usuarios } } });
    await prisma.asignacionCoordinador.deleteMany({ where: { id: ids.asignacion } });
    await prisma.programaPeriodo.deleteMany({ where: { periodoId: ids.periodo } });
    await prisma.periodoAcademico.deleteMany({ where: { id: ids.periodo } });
    await prisma.programa.deleteMany({ where: { id: { in: [ids.a, ids.b] } } });
    await prisma.facultad.deleteMany({ where: { id: ids.facultad } });
    await prisma.$disconnect();
  });

  describe('alcance', () => {
    it('la administración ve ambos programas; la coordinación, solo el suyo, y un programa o convocatoria ajenos son 404', async () => {
      const ambos = await consultar('postulaciones', { convocatoriaId: ids.b1 });
      expect(ambos.total).toBe(3);
      expect(ambos.alcance).toEqual({ tipo: 'institucional' });

      expect(coord.tipo === 'coordinador' && coord.programas).toContain(ids.a);
      expect(coord.tipo === 'coordinador' && coord.programas).not.toContain(ids.b);
      await expect(consultar('postulaciones', { programaId: ids.b }, coord)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('postulaciones', { convocatoriaId: ids.b1 }, coord)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('matriculas', { programaId: ids.b }, coord)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('admisiones', { convocatoriaId: ids.b1 }, coord)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('listas-espera', { convocatoriaId: ids.b1 }, coord)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('documentos-pendientes', { programaId: ids.b }, coord)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('postulaciones', { programaId: 'no-existe' }, admin)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('sin filtros, la coordinación no recibe ninguna fila del programa B en ningún reporte', async () => {
      const propios = ['Reporte BAdmitida', 'Reporte BEspera', 'Reporte BRecibida'];
      const limpio = (filas: FilaReporte[]) => expect(apellidos(filas).filter((a) => propios.some((x) => String(a).startsWith(x)))).toEqual([]);
      limpio(await todas('postulaciones', {}, coord));
      limpio(await todas('documentos-pendientes', {}, coord));
      limpio(await todas('admisiones', {}, coord));
      limpio(await todas('listas-espera', {}, coord));
      limpio(await todas('matriculas', {}, coord));
      const conv = await todas('convocatorias', {}, coord);
      expect(conv.map((f) => f.nombre)).not.toContain(`Convocatoria B1 ${sufijo}`);
      expect(conv.map((f) => f.nombre)).toContain(nombreA1);
      const prog = await todas('programas', {}, coord);
      expect(prog.map((f) => f.codigo)).toContain(`ZRA${sufijo}`);
      expect(prog.map((f) => f.codigo)).not.toContain(`ZRB${sufijo}`);
      // Y la administración sí las ve.
      expect(apellidos(await todas('postulaciones', { programaId: ids.b }))).toHaveLength(3);
    });
  });

  describe('postulaciones', () => {
    it('excluye los borradores, ordena por envío y trae el avance de documentos obligatorios', async () => {
      const r = await consultar('postulaciones', { convocatoriaId: ids.a1 });
      expect(r.total).toBe(5);
      expect(r.filas.map((f) => f.estado)).toEqual(['Recibida', 'En revisión', 'Admitida', 'Lista de espera', 'Lista de espera']);
      expect(r.filas[0]).toMatchObject({ programa: `ZRA${sufijo}`, convocatoria: nombreA1, documentosAprobados: 1, documentosObligatorios: 2 });
      expect(r.filas[1]).toMatchObject({ documentosAprobados: 0, documentosObligatorios: 2, enviadaEn: { texto: '07/11/2026 10:00' } });
      expect(r.columnas.map((c) => c.clave)).toContain('identificacion');
      expect(r.pendientes).toEqual([]);
      await expect(consultar('postulaciones', { estado: 'borrador' })).rejects.toThrow();
    });

    it('pagina con total constante y sin repetir ni omitir filas', async () => {
      const completo = await todas('postulaciones', { convocatoriaId: ids.a1 });
      const vistos: unknown[] = [];
      for (const pagina of [1, 2, 3]) {
        const r = await consultar('postulaciones', { convocatoriaId: ids.a1, tamano: 2, pagina });
        expect(r.total).toBe(5);
        expect(r.filas.length).toBe(pagina === 3 ? 1 : 2);
        vistos.push(...r.filas);
      }
      expect(vistos).toEqual(completo);
      expect((await consultar('postulaciones', { convocatoriaId: ids.a1, tamano: 2, pagina: 4 })).filas).toEqual([]);
    });

    it('filtra por estado y por fecha de envío en hora de Guayaquil (23:30 del 05/11 entra en hasta=05/11)', async () => {
      expect((await consultar('postulaciones', { convocatoriaId: ids.a1, estado: 'lista_espera' })).total).toBe(2);
      const hasta = await consultar('postulaciones', { convocatoriaId: ids.a1, hasta: '2026-11-05' });
      expect(apellidos(hasta.filas)).toEqual([`Reporte Recibida ${sufijo}`]);
      expect(hasta.filas[0]!.enviadaEn).toMatchObject({ texto: '05/11/2026 23:30' });
      const desde = await consultar('postulaciones', { convocatoriaId: ids.a1, desde: '2026-11-06' });
      expect(desde.total).toBe(4);
      expect(apellidos(desde.filas)).not.toContain(`Reporte Recibida ${sufijo}`);
    });
  });

  describe('documentos pendientes', () => {
    it('una fila por documento obligatorio sin archivo, sin revisar o rechazado, con la última revisión', async () => {
      const r = await consultar('documentos-pendientes', { convocatoriaId: ids.a1 });
      expect(r.total).toBe(3);
      const revision = r.filas;
      expect(revision.map((f) => `${f.apellidos}|${f.requisito}|${f.situacion}`)).toEqual([
        `Reporte Recibida ${sufijo}|Título ${sufijo}|Sin archivo`,
        `Reporte Revision ${sufijo}|Cédula ${sufijo}|Pendiente de revisión`,
        `Reporte Revision ${sufijo}|Título ${sufijo}|Rechazado`,
      ]);
      const rechazado = revision.find((f) => f.situacion === 'Rechazado')!;
      expect(rechazado.ultimaRevision).toMatchObject({ texto: '12/11/2026 10:00' });
      expect(JSON.stringify(r)).not.toContain('texto interno');
      // La postulación admitida, las de lista de espera y las de otras convocatorias no cuentan.
      expect((await consultar('documentos-pendientes', { programaId: ids.b })).total).toBe(1);
    });

    it('pagina las filas del cruce con total', async () => {
      const p1 = await consultar('documentos-pendientes', { convocatoriaId: ids.a1, tamano: 2 });
      const p2 = await consultar('documentos-pendientes', { convocatoriaId: ids.a1, tamano: 2, pagina: 2 });
      expect([p1.total, p1.filas.length, p2.total, p2.filas.length]).toEqual([3, 2, 3, 1]);
    });
  });

  describe('admisiones', () => {
    it('resultado, fecha, responsable y origen del cupo; cupos calculados al leer', async () => {
      const r = await consultar('admisiones', { programaId: ids.a });
      expect(r.total).toBe(4);
      const por = (clave: string) => r.filas.find((f) => f.apellidos === `Reporte ${clave} ${sufijo}`)!;
      expect(por('Admitida')).toMatchObject({ resultado: 'Admitida', origenCupo: 'Directo', responsable: expect.stringContaining('Salazar'), fecha: { texto: '10/11/2026 10:00' } });
      expect(por('NoAdmitida')).toMatchObject({ resultado: 'No admitida', origenCupo: null, responsable: 'Sistema' });
      // A1: 3 cupos, 1 asignado, 1 reservado por la oferta vigente (la caducada no reserva) -> 1 disponible.
      expect(por('Admitida')).toMatchObject({ cupos: 3, cuposAsignados: 1, cuposReservados: 1, cuposDisponibles: 1 });
      const b = await consultar('admisiones', { programaId: ids.b });
      expect(b.filas.find((f) => f.apellidos === `Reporte BAdmitida ${sufijo}`)).toMatchObject({ origenCupo: 'Oferta de vacante', cupos: 2, cuposAsignados: 1, cuposReservados: 0, cuposDisponibles: 1 });
    });

    it('filtra por resultado y por la fecha del resultado en hora de Guayaquil', async () => {
      expect((await consultar('admisiones', { programaId: ids.a, resultado: 'lista_espera' })).total).toBe(2);
      const dia = await consultar('admisiones', { programaId: ids.a, desde: '2026-11-11', hasta: '2026-11-11' });
      expect(apellidos(dia.filas)).toEqual([`Reporte Espera2 ${sufijo}`]);
      expect((await consultar('admisiones', { programaId: ids.a, resultado: 'admitida', desde: '2026-11-11' })).total).toBe(0);
    });
  });

  describe('listas de espera', () => {
    it('posición por orden de validación, oferta caducada «Vencida» y vigente «Pendiente», con conteos de ofertas anteriores', async () => {
      const r = await consultar('listas-espera', { convocatoriaId: ids.a1 });
      expect(r.total).toBe(2);
      expect(r.filas[0]).toMatchObject({ posicion: 1, apellidos: `Reporte Espera1 ${sufijo}`, ofertaPendiente: 'Vencida', fechaLimite: { iso: '2026-11-30', texto: '30/11/2026' }, ofertasRechazadas: 1, ofertasVencidas: 1, ofertasAnuladas: 0 });
      expect(r.filas[1]).toMatchObject({ posicion: 2, apellidos: `Reporte Espera2 ${sufijo}`, ofertaPendiente: 'Pendiente', fechaLimite: { iso: '2099-01-01' }, ofertasRechazadas: 0 });
    });

    it('la posición cuenta toda la lista aunque se pida otra página', async () => {
      const segunda = await consultar('listas-espera', { convocatoriaId: ids.a1, tamano: 1, pagina: 2 });
      expect(segunda.total).toBe(2);
      expect(segunda.filas[0]).toMatchObject({ posicion: 2 });
    });

    it('NO escribe nada: las ofertas caducadas siguen Pendientes y no se crea ningún evento de auditoría', async () => {
      const idsOfertas = Object.values(ofertas);
      const instantanea = async () => ({
        ofertas: await prisma.ofertaVacante.findMany({ where: { convocatoriaId: { in: [ids.a1, ids.b1] } }, select: { id: true, estado: true, respondidaEn: true }, orderBy: { id: 'asc' } }),
        auditoria: await prisma.auditoria.count({ where: { recursoId: { in: idsOfertas } } }),
        asignaciones: await prisma.asignacionCupo.count({ where: { convocatoriaId: { in: [ids.a1, ids.b1] } } }),
        postulaciones: await prisma.postulacion.findMany({ where: { id: { in: creados.postulaciones } }, select: { id: true, estado: true, actualizadoEn: true }, orderBy: { id: 'asc' } }),
      });
      const antes = await instantanea();
      await consultar('listas-espera', { convocatoriaId: ids.a1 });
      await consultar('listas-espera', {}, coord);
      await consultar('convocatorias', { programaId: ids.a });
      await consultar('admisiones', { programaId: ids.a });
      const despues = await instantanea();
      expect(despues).toEqual(antes);
      expect(despues.ofertas.find((o) => o.id === ofertas.caducada)?.estado).toBe('pendiente');
    });
  });

  describe('matrículas', () => {
    it('lista con estado y fechas, filtra por estado y por rango, y no trae el código de verificación ni los motivos', async () => {
      const r = await consultar('matriculas', { convocatoriaId: ids.a1 });
      expect(r.total).toBe(1);
      expect(r.filas[0]).toMatchObject({ estado: 'Vigente', matriculadaEn: { texto: '01/12/2026 15:00' }, retiradaEn: null, finalizadaEn: null, programa: `ZRA${sufijo}` });
      const retiradas = await consultar('matriculas', { programaId: ids.b, estado: 'retirada' });
      expect(retiradas.total).toBe(1);
      expect(retiradas.filas[0]).toMatchObject({ estado: 'Retirada', retiradaEn: { texto: '03/12/2026 10:00' } });
      expect((await consultar('matriculas', { programaId: ids.b, estado: 'vigente' })).total).toBe(0);
      expect((await consultar('matriculas', { programaId: ids.a, desde: '2026-12-02' })).total).toBe(0);
      expect((await consultar('matriculas', { programaId: ids.a, desde: '2026-12-01', hasta: '2026-12-01' })).total).toBe(1);
      const texto = JSON.stringify(r) + JSON.stringify(retiradas);
      expect(texto).not.toContain('Motivo libre');
      for (const id of creados.matriculas) expect(texto).not.toContain((await prisma.matricula.findUniqueOrThrow({ where: { id }, select: { codigo: true } })).codigo);
    });
  });

  describe('programas y convocatorias', () => {
    it('facultad y período fuera del alcance (o inexistentes) son 404 y nunca se resuelven sus nombres', async () => {
      const ajena = await prisma.facultad.create({ data: { codigo: `ZX${sufijo}`, nombre: `Facultad ajena ${sufijo}` }, select: { id: true } });
      const periodoAjeno = await prisma.periodoAcademico.create({ data: { codigo: `ZX${sufijo}`, nombre: 'Período ajeno', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') }, select: { id: true } });
      try {
        await expect(consultar('programas', { facultadId: ajena.id }, coord)).rejects.toBeInstanceOf(NotFoundException);
        await expect(consultar('convocatorias', { periodoId: periodoAjeno.id }, coord)).rejects.toBeInstanceOf(NotFoundException);
        await expect(consultar('programas', { facultadId: 'no-existe' })).rejects.toBeInstanceOf(NotFoundException);
        await expect(consultar('convocatorias', { periodoId: 'no-existe' })).rejects.toBeInstanceOf(NotFoundException);
        await expect(consultar('programas', { facultadId: ids.facultad }, coord)).resolves.toBeDefined();
        await expect(consultar('convocatorias', { periodoId: ids.periodo }, coord)).resolves.toBeDefined();
        // La administración sí puede filtrar por un catálogo existente aunque ningún programa lo use.
        expect((await consultar('programas', { facultadId: ajena.id })).total).toBe(0);
      } finally {
        await prisma.periodoAcademico.delete({ where: { id: periodoAjeno.id } });
        await prisma.facultad.delete({ where: { id: ajena.id } });
      }
    });

    it('programas: facultad, duración, períodos, coordinación activa y convocatorias por estado', async () => {
      const r = await consultar('programas', { facultadId: ids.facultad });
      expect(r.total).toBe(2);
      const a = r.filas.find((f) => f.codigo === `ZRA${sufijo}`)!;
      expect(a).toMatchObject({ facultad: `Facultad de reportes ${sufijo}`, estado: 'Activo', modalidad: 'Virtual', duracion: '12 meses', periodos: 1, convocatorias: 2 });
      expect(a.coordinadores).toContain('Herrera');
      expect(a.convocatoriasPorEstado).toBe('Abierta: 1; En curso: 1');
      const b = r.filas.find((f) => f.codigo === `ZRB${sufijo}`)!;
      expect(b).toMatchObject({ duracion: null, coordinadores: null, convocatorias: 1 });
      expect((await consultar('programas', { facultadId: ids.facultad, estado: 'inactivo' })).total).toBe(0);
      expect((await consultar('programas', { facultadId: ids.facultad }, coord)).total).toBe(1);
    });

    it('convocatorias: fechas DD/MM/AAAA, postulaciones por estado sin borradores y cupos calculados', async () => {
      const r = await consultar('convocatorias', { programaId: ids.a });
      expect(r.total).toBe(2);
      const a1 = r.filas.find((f) => f.nombre === nombreA1)!;
      expect(a1).toMatchObject({
        estado: 'En curso',
        apertura: { iso: '2026-11-01', texto: '01/11/2026' },
        cierre: { texto: '20/11/2026' },
        cupos: 3,
        postulaciones: 5,
        recibidas: 1,
        enRevision: 1,
        admitidas: 1,
        listaEspera: 2,
        noAdmitidas: 0,
        cuposAsignados: 1,
        cuposReservados: 1,
        cuposDisponibles: 1,
      });
      expect((await consultar('convocatorias', { programaId: ids.a, estado: 'abierta' })).total).toBe(1);
      expect((await consultar('convocatorias', { programaId: ids.a, desde: '2026-10-15' })).total).toBe(1);
      expect((await consultar('convocatorias', { programaId: ids.a, hasta: '2026-10-01' })).total).toBe(1);
    });
  });

  describe('exportación (fase D)', () => {
    const exportar = (tipo: Parameters<ReportesService['exportar']>[0], datos: Partial<FiltroReporteDto>, formato: 'xlsx' | 'pdf', quien: Quien, actorId: string) =>
      reportes.exportar(tipo, filtro(datos), formato, quien, { id: actorId, nombres: 'Rosa', apellidos: 'Salazar' });
    const hojas = async (contenido: Buffer) => {
      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(contenido as never);
      return libro;
    };

    it('la coordinación exporta solo su programa, y el archivo lleva el id del evento de auditoría con filtros y filas', async () => {
      const archivo = await exportar('postulaciones', { convocatoriaId: ids.a1, estado: 'lista_espera' }, 'xlsx', coord, coordId);
      expect(archivo.nombre).toMatch(/^reporte-postulaciones-\d{8}-\d{4}\.xlsx$/);
      const libro = await hojas(archivo.contenido);
      const info = libro.getWorksheet('Información')!;
      const datos = new Map<string, unknown>();
      info.eachRow((fila) => datos.set(String(fila.getCell(1).value).trim(), fila.getCell(2).value));
      const id = String(datos.get('Identificador de exportación'));
      expect(datos.get('Rol')).toBe('Coordinador');
      expect(datos.get('Número de filas')).toBe(2);
      expect(datos.get('Convocatoria')).toBe(nombreA1);
      expect(datos.get('Estado')).toBe('Lista de espera');
      const evento = await prisma.auditoria.findUniqueOrThrow({ where: { id } });
      expect(evento).toMatchObject({ accion: 'reporte.exportado', recurso: 'reporte', recursoId: 'postulaciones', actorId: coordId });
      expect(evento.valorNuevo).toMatchObject({ tipo: 'postulaciones', formato: 'xlsx', filas: 2, filtros: { convocatoriaId: ids.a1, estado: 'lista_espera' }, alcance: expect.stringContaining('Programas:') });
      const hoja = libro.getWorksheet('Datos')!;
      expect(hoja.rowCount).toBe(3);
    });

    it('sin filtros, la coordinación no recibe filas del programa B (ni en XLSX ni en PDF) y un programa ajeno es 404', async () => {
      const libro = await hojas((await exportar('matriculas', {}, 'xlsx', coord, coordId)).contenido);
      const texto = JSON.stringify(libro.getWorksheet('Datos')!.getSheetValues());
      expect(texto).not.toContain(`Reporte BAdmitida ${sufijo}`);
      expect(texto).toContain(`Reporte Admitida ${sufijo}`);
      await expect(exportar('postulaciones', { programaId: ids.b }, 'pdf', coord, coordId)).rejects.toBeInstanceOf(NotFoundException);
      const pdf = await exportar('postulaciones', { programaId: ids.a }, 'pdf', coord, coordId);
      expect(pdf.contenido.subarray(0, 4).toString()).toBe('%PDF');
    });

    it('el evento lleva programaId solo si el filtro deja un único programa', async () => {
      const con = await hojas((await exportar('postulaciones', { programaId: ids.a }, 'xlsx', admin, adminId)).contenido);
      const sin = await hojas((await exportar('postulaciones', {}, 'xlsx', admin, adminId)).contenido);
      const idDe = (l: ExcelJS.Workbook) => {
        let id = '';
        l.getWorksheet('Información')!.eachRow((f) => {
          if (String(f.getCell(1).value) === 'Identificador de exportación') id = String(f.getCell(2).value);
        });
        return id;
      };
      expect((await prisma.auditoria.findUniqueOrThrow({ where: { id: idDe(con) } })).programaId).toBe(ids.a);
      expect((await prisma.auditoria.findUniqueOrThrow({ where: { id: idDe(sin) } })).programaId).toBeNull();
    });

    it('un reporte no exportable (riesgos) no se exporta y no deja evento de auditoría', async () => {
      const antes = await prisma.auditoria.count({ where: { accion: 'reporte.exportado', actorId: adminId } });
      await expect(exportar('riesgos', {}, 'xlsx', admin, adminId)).rejects.toBeInstanceOf(NotFoundException);
      expect(await prisma.auditoria.count({ where: { accion: 'reporte.exportado', actorId: adminId } })).toBe(antes);
    });
  });

  it('ningún reporte entrega datos sensibles (teléfono, hash, contraseñas, código de verificación)', async () => {
    const tipos = ['programas', 'convocatorias', 'postulaciones', 'documentos-pendientes', 'admisiones', 'listas-espera', 'matriculas'] as const;
    for (const tipo of tipos) {
      const texto = JSON.stringify(await consultar(tipo, { tamano: 100 }));
      for (const prohibido of ['+593990000077', 'contrasena', 'telefono', 'fechaNacimiento', 'direccion', 'codigoVerificacion']) {
        expect([tipo, texto.includes(prohibido)]).toEqual([tipo, false]);
      }
    }
    // La identificación (cédula ficticia) sí está en los reportes de gestión de personas.
    const post = await todas('postulaciones', { programaId: ids.a });
    expect(CEDULAS).toContain(post[0]!.identificacion);
  });
});
