import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { fechaHoraVista, instanteEnZona, zonaInstitucional } from '../comun/zona-horaria.js';
import { cursosDeTutor, tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import { aFecha, conflicto, deFecha, noEncontrado, solicitudIncorrecta } from '../institucional/comun.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import type { Quien } from '../calificaciones/planes.service.js';
import type { AnularRegistroDto, CambiarEstadoCompromisoDto, CompromisoDto, FiltroSeguimientoGestionDto, FiltroSeguimientoTutorDto, NIVELES_FILTRO_RIESGO, RegistroSeguimientoDto } from './dto.js';
import { vistaRiesgo, type AudienciaRiesgo } from './riesgo-vista.js';
import { IndicadoresService, resumirIndicadores, type OpcionesIndicadores } from './indicadores.service.js';
import { cursoPermiteEscribir, esFutura, estaVencido, fechaTexto, hoyEnZona, validarCambioEstado, validarDatosDeTipo, type EstadoCompromiso } from './reglas.js';

type Tx = Prisma.TransactionClient;

const TAMANO_POR_DEFECTO = 50;

function agrupar<T>(lista: T[], clave: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of lista) {
    const l = m.get(clave(x));
    if (l) l.push(x);
    else m.set(clave(x), [x]);
  }
  return m;
}

const PERSONA = { select: { id: true, nombres: true, apellidos: true } } as const;

const INCLUIR_REGISTRO = {
  asignatura: { select: { id: true, nombre: true } },
  autor: PERSONA,
  anuladoPor: PERSONA,
  reemplazo: { select: { id: true } },
} satisfies Prisma.RegistroSeguimientoInclude;

const INCLUIR_COMPROMISO = {
  autor: PERSONA,
  historial: { orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }], select: { estadoAnterior: true, estadoNuevo: true, motivo: true, creadoEn: true, actor: PERSONA } },
} satisfies Prisma.CompromisoInclude;

type RegistroLeido = Prisma.RegistroSeguimientoGetPayload<{ include: typeof INCLUIR_REGISTRO }>;
type CompromisoLeido = Prisma.CompromisoGetPayload<{ include: typeof INCLUIR_COMPROMISO }>;

const DATOS_MATRICULA = {
  id: true,
  estado: true,
  matriculadaEn: true,
  retiradaEn: true,
  riesgoActual: { select: { nivel: true, indicadores: true, versionCriterios: true, calculadoEn: true } },
  estudiante: { select: { id: true, nombres: true, apellidos: true, correo: true } },
  convocatoria: { select: { id: true, nombre: true, estado: true, programa: { select: { id: true, codigo: true, nombre: true } }, curso: { select: { id: true, nombre: true } } } },
} satisfies Prisma.MatriculaSelect;

type MatriculaLeida = Prisma.MatriculaGetPayload<{ select: typeof DATOS_MATRICULA }>;

interface MatriculaConCurso extends MatriculaLeida {
  curso: { id: string; nombre: string };
}

/** Nombres de las asignaturas de los cursos dados, en una consulta (para escribir el riesgo por asignatura). */
async function nombresDeAsignaturas(cliente: Tx | PrismaService, cursoIds: string[]): Promise<Map<string, string>> {
  if (!cursoIds.length) return new Map();
  const filas = await cliente.asignatura.findMany({ where: { cursoId: { in: [...new Set(cursoIds)] } }, select: { id: true, nombre: true } });
  return new Map(filas.map((a) => [a.id, a.nombre]));
}

function cursoResumen(m: MatriculaConCurso) {
  const estado = estadoDeCurso(m.convocatoria.estado);
  return { id: m.curso.id, nombre: m.curso.nombre, estado, estadoEtiqueta: ETIQUETA_ESTADO_CURSO[estado] };
}

function vistaRegistro(r: RegistroLeido) {
  return {
    id: r.id,
    tipo: r.tipo,
    medio: r.medio,
    resultado: r.resultado,
    fechaContacto: fechaHoraVista(r.fechaContacto),
    descripcion: r.descripcion,
    asignatura: r.asignatura,
    autor: r.autor,
    creadoEn: fechaHoraVista(r.creadoEn),
    anulacion: r.anuladoEn && r.anuladoPor ? { anuladoPor: r.anuladoPor, anuladoEn: fechaHoraVista(r.anuladoEn), motivo: r.motivoAnulacion } : null,
    reemplazaAId: r.reemplazaAId,
    reemplazadoPorId: r.reemplazo?.id ?? null,
  };
}

function fechaLimiteVista(f: Date) {
  const fecha = deFecha(f);
  return { fecha, texto: fechaTexto(fecha) };
}

function vistaCompromiso(c: CompromisoLeido, ahora: Date) {
  return {
    id: c.id,
    registroId: c.registroId,
    descripcion: c.descripcion,
    fechaLimite: fechaLimiteVista(c.fechaLimite),
    estado: c.estado,
    vencido: estaVencido(c.estado, c.fechaLimite, ahora),
    autor: c.autor,
    creadoEn: fechaHoraVista(c.creadoEn),
    historial: c.historial.map((h) => ({ estadoAnterior: h.estadoAnterior, estadoNuevo: h.estadoNuevo, motivo: h.motivo, actor: h.actor, creadoEn: fechaHoraVista(h.creadoEn) })),
  };
}

/**
 * Seguimiento académico: registros, compromisos y su historial (§13.1; D-278…D-288). Solo el tutor escribe, dentro de su alcance
 * (D-085, D-089; fuera de él, 404). Coordinación (sus programas) y administración solo leen (D-278). El estudiante ve lo suyo sin las
 * observaciones internas, sin los registros anulados y sin autoría (D-283). Las tablas son el historial: crear no se audita aparte (D-287).
 */
@Injectable()
export class SeguimientoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SeguimientoService.name);
  private temporizador?: NodeJS.Timeout;
  /** Evita solapar pasadas del temporizador si una tarda más que el intervalo. */
  private enMarcha = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly indicadores: IndicadoresService,
    private readonly notificaciones: NotificacionesService = new NotificacionesService(prisma),
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = async () => {
      if (this.enMarcha) return;
      this.enMarcha = true;
      try {
        await this.avisarCompromisosVencidos();
      } catch (e) {
        this.logger.error('No se pudieron avisar los compromisos vencidos', e);
      } finally {
        this.enMarcha = false;
      }
    };
    void ejecutar();
    this.temporizador = setInterval(ejecutar, 60_000);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /**
   * Módulo 14 (D-288, D-296): al terminar el día de la fecha límite en la zona de la institución, un compromiso que sigue pendiente se avisa una sola vez, en
   * el momento en que vence y sin antelación (D-319: solo si venció en los últimos 2 días; no se avisan vencimientos antiguos): al estudiante y a su autor (el tutor). Cada aviso lleva su propia clave; el primero, `compromiso.vencido:<id>`,
   * es el que impide repetir. Las matrículas retiradas no se avisan (ni al estudiante ni al tutor). Ninguno sale del riesgo (§23). Devuelve cuántos compromisos avisó; `compromisoIds` limita la revisión (pruebas).
   */
  async avisarCompromisosVencidos(ahora: Date = new Date(), compromisoIds: string[] | null = null): Promise<number> {
    const zona = zonaInstitucional();
    const candidatos = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM compromisos c
      JOIN matriculas m ON m.id = c.matricula_id AND m.estado <> 'retirada'
      WHERE c.estado = 'pendiente'
        AND (c.fecha_limite + 1)::timestamp AT TIME ZONE ${zona} <= ${ahora}::timestamptz
        AND (c.fecha_limite + 3)::timestamp AT TIME ZONE ${zona} > ${ahora}::timestamptz
        AND (${compromisoIds}::text[] IS NULL OR c.id = ANY(${compromisoIds}::text[]))
        AND NOT EXISTS (SELECT 1 FROM eventos_notificacion e WHERE e.clave_evento = 'compromiso.vencido:' || c.id)
      ORDER BY c.fecha_limite, c.id LIMIT 500`;
    let avisados = 0;
    for (const { id } of candidatos) {
      const hecho = await this.prisma.$transaction(async (tx) => {
        // Con la fila bloqueada, un cambio de estado simultáneo (cumplido, cancelado…) espera o ya no vence.
        const [c] = await tx.$queryRaw<{ matricula_id: string; fecha_limite: Date; estado: EstadoCompromiso; matricula_estado: string }[]>`
          SELECT c.matricula_id, c.fecha_limite, c.estado, m.estado::text AS matricula_estado FROM compromisos c JOIN matriculas m ON m.id = c.matricula_id WHERE c.id = ${id} FOR UPDATE OF c`;
        if (!c || c.matricula_estado === 'retirada' || !estaVencido(c.estado, c.fecha_limite, ahora)) return false;
        const datos = { compromisoId: id, matriculaId: c.matricula_id };
        await this.notificaciones.emitir({ tipo: 'compromiso_vencido', claveEvento: `compromiso.vencido:${id}`, recurso: 'compromiso', recursoId: id, datos: { ...datos, audiencia: 'estudiante' } }, tx);
        await this.notificaciones.emitir({ tipo: 'compromiso_vencido', claveEvento: `compromiso.vencido:${id}:tutor`, recurso: 'compromiso', recursoId: id, datos: { ...datos, audiencia: 'tutor' } }, tx);
        return true;
      });
      if (hecho) avisados += 1;
    }
    return avisados;
  }

  // ------------------------------------------------------------------ lecturas del tutor

  async listarTutor(tutorId: string, filtros: FiltroSeguimientoTutorDto) {
    const alcance = await cursosDeTutor(this.prisma, tutorId);
    if (filtros.cursoId && !alcance.has(filtros.cursoId)) throw noEncontrado('El curso no existe.');
    let cursoIds = filtros.cursoId ? [filtros.cursoId] : [...alcance.keys()];
    if (filtros.asignaturaId) {
      const a = await this.prisma.asignatura.findUnique({ where: { id: filtros.asignaturaId }, select: { cursoId: true } });
      if (!a || !(await tutorAlcanzaAsignatura(this.prisma, tutorId, filtros.asignaturaId)) || (filtros.cursoId && a.cursoId !== filtros.cursoId)) {
        throw noEncontrado('La asignatura no existe.');
      }
      cursoIds = [a.cursoId];
    }
    const donde: Prisma.MatriculaWhereInput = { convocatoria: { curso: { id: { in: cursoIds } } } };
    // D-282: los indicadores solo cubren las asignaturas que el tutor alcanza (o la filtrada).
    const opciones = opcionesDeTutor(alcance, filtros.asignaturaId);
    // El nivel del tutor se deriva de sus asignaturas: el filtro por nivel se aplica sobre ese nivel derivado, no en la consulta.
    return { estudiantes: (await this.listar(donde, filtros.incluirRetiradas === 'true', filtros.asignaturaId, false, opciones, { audiencia: 'tutor', filtro: filtros.riesgo })).estudiantes };
  }

  async detalleTutor(tutorId: string, matriculaId: string) {
    const m = await this.matriculaDeTutor(this.prisma, tutorId, matriculaId);
    const alcance = await cursosDeTutor(this.prisma, tutorId);
    return this.detalle(this.prisma, m, false, opcionesDeTutor(alcance), { tipo: 'tutor', usuarioId: tutorId });
  }

  // ------------------------------------------------------------------ lecturas de gestión

  /** `alcance`: programas del coordinador; `undefined` para el administrador. */
  async listarGestion(filtros: FiltroSeguimientoGestionDto, alcance: string[] | undefined) {
    if (alcance && filtros.programaId && !alcance.includes(filtros.programaId)) throw noEncontrado('El programa no existe.');
    const donde: Prisma.MatriculaWhereInput = {
      convocatoria: {
        ...(filtros.convocatoriaId && { id: filtros.convocatoriaId }),
        ...(filtros.programaId ? { programaId: filtros.programaId } : alcance && { programaId: { in: alcance } }),
        ...(filtros.cursoId && { curso: { id: filtros.cursoId } }),
      },
      ...(filtros.riesgo && dondeRiesgo(filtros.riesgo)),
    };
    const pagina = filtros.pagina ?? 1;
    const tamano = filtros.tamano ?? TAMANO_POR_DEFECTO;
    const r = await this.listar(donde, filtros.incluirRetiradas === 'true', undefined, true, {}, { audiencia: alcance ? 'coordinador' : 'administrador' }, { pagina, tamano });
    return { estudiantes: r.estudiantes, total: r.total, pagina, tamano };
  }

  async detalleGestion(matriculaId: string, alcance: string[] | undefined) {
    const m = await this.cargarMatricula(this.prisma, matriculaId);
    if (!m || (alcance && !alcance.includes(m.convocatoria.programa.id))) throw noEncontrado('La matrícula no existe.');
    // P4: la nota provisional ponderada solo la ve el administrador; el coordinador ve los demás indicadores.
    return this.detalle(this.prisma, m, true, {}, alcance ? null : { tipo: 'admin' });
  }

  /**
   * Conteos agregados para el panel de gestión (D-285: factuales, sin umbrales). `alcance`: programas del coordinador; `undefined`: administrador.
   * «Entregas por revisar» usa el criterio de la bandeja de actividades (D-216): entrega con intentos y sin calificar, o con un intento
   * posterior al que cuenta; solo actividades publicadas y matrículas no retiradas (las evaluaciones por revisar no entran).
   * «Postulaciones en proceso»: estados recibida, en revisión, pendiente de corrección y validada.
   * Cursos de convocatorias canceladas no cuentan en ninguna consulta de matrículas; los suspendidos sí (siguen existiendo, solo en lectura).
   * D-306: ya no incluye «estudiantes con calificación bajo el mínimo».
   */
  async resumenGestion(alcance: string[] | undefined) {
    const ahora = new Date();
    const deProgramas: Prisma.ConvocatoriaWhereInput = alcance ? { programaId: { in: alcance } } : {};
    const deMatriculas: Prisma.ConvocatoriaWhereInput = { ...deProgramas, estado: { not: 'cancelada' } };
    const [matriculasVigentes, postulaciones, entregasPorRevisar, compromisos, riesgo] = await Promise.all([
      this.prisma.matricula.count({ where: { estado: 'vigente', convocatoria: { ...deMatriculas, curso: { isNot: null } } } }),
      this.prisma.postulacion.count({ where: { estado: { in: ['recibida', 'en_revision', 'pendiente_correccion', 'validada'] }, convocatoria: deProgramas } }),
      this.contarEntregasPorRevisar(alcance),
      this.prisma.compromiso.findMany({ where: { estado: 'pendiente', matricula: { estado: 'vigente', convocatoria: deMatriculas } }, select: { fechaLimite: true } }),
      this.contarRiesgo(alcance),
    ]);
    return {
      calculadoEn: fechaHoraVista(ahora),
      matriculasVigentes,
      // D-421: recuentos por nivel de las matrículas vigentes (el nivel del curso; sin evaluación o «Sin calcular» van aparte).
      riesgo,
      postulacionesEnProceso: postulaciones,
      entregasPorRevisar,
      compromisosVencidos: compromisos.filter((c) => estaVencido('pendiente', c.fechaLimite, ahora)).length,
    };
  }

  /** Matrículas vigentes por nivel de riesgo vigente (D-421), en una consulta. Las que no tienen evaluación o están «Sin calcular» suman a `sinCalcular`. */
  private async contarRiesgo(alcance: string[] | undefined): Promise<{ alto: number; medio: number; bajo: number; sinCalcular: number }> {
    const programas = alcance ? (alcance.length ? Prisma.sql`AND cv.programa_id IN (${Prisma.join(alcance)})` : Prisma.sql`AND FALSE`) : Prisma.empty;
    const filas = await this.prisma.$queryRaw<{ nivel: string | null; n: number }[]>`
      SELECT er.nivel::text AS nivel, COUNT(*)::int AS n
      FROM matriculas m
      JOIN convocatorias cv ON cv.id = m.convocatoria_id
      JOIN cursos cu ON cu.convocatoria_id = cv.id
      LEFT JOIN evaluaciones_riesgo er ON er.id = m.riesgo_actual_id
      WHERE m.estado::text = 'vigente' AND cv.estado::text <> 'cancelada' ${programas}
      GROUP BY er.nivel`;
    const cuenta = (nivel: string) => filas.find((f) => f.nivel === nivel)?.n ?? 0;
    return { alto: cuenta('alto'), medio: cuenta('medio'), bajo: cuenta('bajo'), sinCalcular: filas.filter((f) => f.nivel === null).reduce((t, f) => t + f.n, 0) };
  }

  /** Cuenta en SQL las entregas por revisar (mismo criterio que la bandeja de actividades, D-216). */
  private async contarEntregasPorRevisar(alcance: string[] | undefined): Promise<number> {
    const programas = alcance ? (alcance.length ? Prisma.sql`AND cv.programa_id IN (${Prisma.join(alcance)})` : Prisma.sql`AND FALSE`) : Prisma.empty;
    const filas = await this.prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS n
      FROM entregas e
      JOIN actividades a ON a.id = e.actividad_id
      JOIN asignaturas s ON s.id = a.asignatura_id
      JOIN cursos cu ON cu.id = s.curso_id
      JOIN convocatorias cv ON cv.id = cu.convocatoria_id
      LEFT JOIN matriculas m ON m.id = e.matricula_id
      LEFT JOIN calificaciones c ON c.entrega_id = e.id
      LEFT JOIN intentos_entrega ci ON ci.id = c.intento_id
      WHERE a.estado::text = 'publicada'
        AND cv.estado::text <> 'cancelada'
        AND (e.matricula_id IS NULL OR m.estado::text <> 'retirada')
        ${programas}
        AND EXISTS (SELECT 1 FROM intentos_entrega i WHERE i.entrega_id = e.id)
        AND (c.id IS NULL OR (ci.id IS NOT NULL AND (SELECT MAX(i.numero) FROM intentos_entrega i WHERE i.entrega_id = e.id) > ci.numero))`;
    return filas[0]?.n ?? 0;
  }

  // ------------------------------------------------------------------ vista del estudiante

  /** D-283: solo SUS matrículas (la sesión), contactos y seguimientos no anulados, compromisos con historial; sin observaciones, sin autoría. */
  async miSeguimiento(usuarioId: string) {
    const ahora = new Date();
    const matriculas = await this.prisma.matricula.findMany({
      where: { estudianteId: usuarioId, estado: { in: ['vigente', 'finalizada'] }, convocatoria: { estado: { not: 'cancelada' }, curso: { isNot: null } } },
      orderBy: [{ matriculadaEn: 'desc' }, { id: 'asc' }],
      select: { id: true, estado: true, riesgoActual: { select: { nivel: true, indicadores: true, versionCriterios: true, calculadoEn: true } }, convocatoria: { select: { estado: true, curso: { select: { id: true, nombre: true } } } } },
    });
    const nombres = await nombresDeAsignaturas(this.prisma, matriculas.map((m) => m.convocatoria.curso!.id));
    const cursos = [];
    // Indicadores factuales propios, en bloque: sin nivel de riesgo y solo con notas publicadas.
    const indicadores = await this.indicadores.deMatriculas(
      matriculas.map((m) => ({ matriculaId: m.id, cursoId: m.convocatoria.curso!.id })),
      { soloPublicadas: true },
      ahora,
    );
    // Registros y compromisos de todas las matrículas en dos consultas (sin una por curso).
    const ids = matriculas.map((m) => m.id);
    const [todosRegistros, todosCompromisos] = await Promise.all([
      this.prisma.registroSeguimiento.findMany({
        where: { matriculaId: { in: ids }, anuladoEn: null, tipo: { in: ['contacto_tutoria', 'seguimiento'] } },
        orderBy: [{ fechaContacto: 'desc' }, { id: 'asc' }],
        select: { id: true, matriculaId: true, tipo: true, medio: true, resultado: true, fechaContacto: true, descripcion: true, asignatura: { select: { id: true, nombre: true } } },
      }),
      this.prisma.compromiso.findMany({
        where: { matriculaId: { in: ids } },
        orderBy: [{ fechaLimite: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          matriculaId: true,
          descripcion: true,
          fechaLimite: true,
          estado: true,
          creadoEn: true,
          historial: { orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }], select: { estadoAnterior: true, estadoNuevo: true, motivo: true, creadoEn: true } },
        },
      }),
    ]);
    const registrosDe = agrupar(todosRegistros, (r) => r.matriculaId);
    const compromisosDe = agrupar(todosCompromisos, (c) => c.matriculaId);
    for (const m of matriculas) {
      const curso = m.convocatoria.curso!;
      const estado = estadoDeCurso(m.convocatoria.estado);
      cursos.push({
        matriculaId: m.id,
        curso: { id: curso.id, nombre: curso.nombre, estado, estadoEtiqueta: ETIQUETA_ESTADO_CURSO[estado] },
        soloLectura: m.estado === 'finalizada',
        indicadores: indicadores.get(m.id)!,
        // D-392, D-415: el estudiante ve su progreso, su nivel y sus puntos.
        riesgo: vistaRiesgo(m.riesgoActual, { audiencia: 'estudiante', nombres }),
        registros: (registrosDe.get(m.id) ?? []).map((r) => ({ id: r.id, tipo: r.tipo, medio: r.medio, resultado: r.resultado, fechaContacto: fechaHoraVista(r.fechaContacto), descripcion: r.descripcion, asignatura: r.asignatura })),
        // M3: sin `registroId` (el estudiante no ve el registro de origen, que puede ser una observación interna).
        compromisos: (compromisosDe.get(m.id) ?? []).map((c) => ({
          id: c.id,
          descripcion: c.descripcion,
          fechaLimite: fechaLimiteVista(c.fechaLimite),
          estado: c.estado,
          vencido: estaVencido(c.estado, c.fechaLimite, ahora),
          creadoEn: fechaHoraVista(c.creadoEn),
          historial: c.historial.map((h) => ({ estadoAnterior: h.estadoAnterior, estadoNuevo: h.estadoNuevo, motivo: h.motivo, creadoEn: fechaHoraVista(h.creadoEn) })),
        })),
      });
    }
    return { cursos };
  }

  // ------------------------------------------------------------------ escrituras del tutor

  async crearRegistro(actor: Actor, matriculaId: string, dto: RegistroSeguimientoDto, ahora = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      const m = await this.matriculaEscribible(tx, actor.id, matriculaId);
      const id = await this.insertarRegistro(tx, actor, m, dto, ahora, null);
      return { registro: vistaRegistro(await tx.registroSeguimiento.findUniqueOrThrow({ where: { id }, include: INCLUIR_REGISTRO })) };
    });
  }

  async crearCompromiso(actor: Actor, matriculaId: string, dto: CompromisoDto, ahora = new Date()) {
    const descripcion = textoDe(dto.descripcion, 'descripcion', 'La descripción');
    const fechaLimite = aFecha(dto.fechaLimite, 'fecha límite');
    if (dto.fechaLimite < hoyEnZona(ahora)) throw solicitudIncorrecta('fecha-pasada', 'La fecha límite no puede ser anterior a hoy.');
    return this.prisma.$transaction(async (tx) => {
      const m = await this.matriculaEscribible(tx, actor.id, matriculaId);
      if (dto.registroId) {
        // M2: FOR SHARE sobre el registro de origen: una anulación simultánea (FOR UPDATE) espera, o este compromiso ve el registro ya anulado.
        const r = (await tx.$queryRaw<{ anulado: boolean }[]>`SELECT (anulado_en IS NOT NULL) AS anulado FROM registros_seguimiento WHERE id = ${dto.registroId} AND matricula_id = ${m.id} FOR SHARE`)[0];
        if (!r) throw noEncontrado('El registro no existe.');
        if (r.anulado) throw conflicto('registro-anulado', 'El registro está anulado: no puede originar un compromiso.');
      }
      const c = await tx.compromiso.create({ data: { matriculaId: m.id, registroId: dto.registroId ?? null, autorId: actor.id, descripcion, fechaLimite }, select: { id: true } });
      await tx.historialCompromiso.create({ data: { compromisoId: c.id, estadoAnterior: null, estadoNuevo: 'pendiente', actorId: actor.id } });
      // Módulo 14 (§14.2): aviso al estudiante; sin la descripción ni la fecha en el evento (D-297).
      await this.notificaciones.emitir({ tipo: 'compromiso_asignado', claveEvento: `compromiso.asignado:${c.id}`, recurso: 'compromiso', recursoId: c.id, datos: { compromisoId: c.id, matriculaId: m.id } }, tx);
      return { compromiso: vistaCompromiso(await tx.compromiso.findUniqueOrThrow({ where: { id: c.id }, include: INCLUIR_COMPROMISO }), ahora) };
    });
  }

  /** D-281: solo desde pendiente; «no cumplido» y «cancelado» exigen motivo; el cambio queda en el historial y en la auditoría (D-287). */
  async cambiarEstadoCompromiso(actor: Actor, compromisoId: string, dto: CambiarEstadoCompromisoDto, ahora = new Date()) {
    const motivo = dto.motivo?.trim() ? dto.motivo.trim().replace(/[ \t]+/g, ' ') : null;
    return this.prisma.$transaction(async (tx) => {
      const previo = await tx.compromiso.findUnique({ where: { id: compromisoId }, select: { matriculaId: true } });
      if (!previo) throw noEncontrado('El compromiso no existe.');
      const m = await this.matriculaEscribible(tx, actor.id, previo.matriculaId);
      // Bloqueo de la fila: dos cambios simultáneos no pueden salir ambos de «pendiente».
      await tx.$queryRaw`SELECT id FROM compromisos WHERE id = ${compromisoId} FOR UPDATE`;
      const c = await tx.compromiso.findUniqueOrThrow({ where: { id: compromisoId }, select: { estado: true } });
      const error = validarCambioEstado(c.estado, dto.estado, motivo);
      if (error === 'transicion-invalida') throw conflicto(error, `Un compromiso ${etiquetaEstado(c.estado)} no cambia de estado.`);
      if (error === 'motivo-obligatorio') throw solicitudIncorrecta(error, 'Escribe el motivo (al menos 3 caracteres).');
      if (motivo && motivo.length > 2000) throw solicitudIncorrecta('motivo-largo', 'El motivo no puede superar 2000 caracteres.');
      await tx.compromiso.update({ where: { id: compromisoId }, data: { estado: dto.estado } });
      await tx.historialCompromiso.create({ data: { compromisoId, estadoAnterior: c.estado, estadoNuevo: dto.estado, actorId: actor.id, motivo } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'seguimiento.compromiso_estado',
          recurso: 'compromiso',
          recursoId: compromisoId,
          valorAnterior: { estado: c.estado },
          valorNuevo: { estado: dto.estado, matriculaId: m.id },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      // Módulo 14 (§14.2): un compromiso sale de «pendiente» una sola vez, así que la clave es única; el motivo no viaja en el aviso (D-297).
      await this.notificaciones.emitir({ tipo: 'compromiso_estado_cambiado', claveEvento: `compromiso.estado:${compromisoId}`, recurso: 'compromiso', recursoId: compromisoId, datos: { compromisoId, matriculaId: m.id } }, tx);
      return { compromiso: vistaCompromiso(await tx.compromiso.findUniqueOrThrow({ where: { id: compromisoId }, include: INCLUIR_COMPROMISO }), ahora) };
    });
  }

  /** D-280 y D-282: solo el autor anula; con motivo; opcionalmente crea en la misma transacción el registro corregido, enlazado. */
  async anularRegistro(actor: Actor, registroId: string, dto: AnularRegistroDto, ahora = new Date()) {
    const motivo = textoDe(dto.motivo, 'motivo', 'El motivo');
    if (motivo.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo (al menos 3 caracteres).');
    return this.prisma.$transaction(async (tx) => {
      const previo = await tx.registroSeguimiento.findUnique({ where: { id: registroId }, select: { matriculaId: true } });
      if (!previo) throw noEncontrado('El registro no existe.');
      const m = await this.matriculaEscribible(tx, actor.id, previo.matriculaId);
      await tx.$queryRaw`SELECT id FROM registros_seguimiento WHERE id = ${registroId} FOR UPDATE`;
      const r = await tx.registroSeguimiento.findUniqueOrThrow({ where: { id: registroId }, select: { autorId: true, anuladoEn: true, tipo: true } });
      if (r.autorId !== actor.id) throw conflicto('solo-el-autor', 'Solo quien escribió el registro puede anularlo.');
      if (r.anuladoEn) throw conflicto('ya-anulado', 'El registro ya está anulado.');
      await tx.registroSeguimiento.update({ where: { id: registroId }, data: { anuladoPorId: actor.id, anuladoEn: ahora, motivoAnulacion: motivo } });
      // D-307: el reemplazo sigue siendo opcional (se puede anular sin escribir el registro corregido).
      const nuevoId = dto.reemplazo ? await this.insertarRegistro(tx, actor, m, dto.reemplazo, ahora, registroId) : null;
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'seguimiento.registro_anulado',
          recurso: 'registro_seguimiento',
          recursoId: registroId,
          valorAnterior: { anulado: false },
          valorNuevo: { anulado: true, matriculaId: m.id, tipo: r.tipo, reemplazoId: nuevoId },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      const anulado = await tx.registroSeguimiento.findUniqueOrThrow({ where: { id: registroId }, include: INCLUIR_REGISTRO });
      const reemplazo = nuevoId ? await tx.registroSeguimiento.findUniqueOrThrow({ where: { id: nuevoId }, include: INCLUIR_REGISTRO }) : null;
      return { registro: vistaRegistro(anulado), reemplazo: reemplazo && vistaRegistro(reemplazo) };
    });
  }

  // ------------------------------------------------------------------ internos

  private async insertarRegistro(tx: Tx, actor: Actor, m: MatriculaConCurso, dto: RegistroSeguimientoDto, ahora: Date, reemplazaAId: string | null): Promise<string> {
    const descripcion = textoDe(dto.descripcion, 'descripcion', 'La descripción');
    const error = validarDatosDeTipo(dto.tipo, dto.medio, dto.resultado);
    if (error) throw solicitudIncorrecta('datos-invalidos', error);
    const fecha = instanteEnZona(dto.fechaContacto);
    if (!fecha) throw solicitudIncorrecta('fecha-invalida', 'La fecha y hora del contacto no son válidas.');
    if (esFutura(fecha, ahora)) throw solicitudIncorrecta('fecha-futura', 'La fecha del contacto no puede ser futura.');
    // M6: el contacto no puede ser de un día anterior a la matrícula (se compara por día en America/Guayaquil).
    if (hoyEnZona(fecha) < hoyEnZona(m.matriculadaEn)) throw solicitudIncorrecta('fecha-anterior-matricula', 'La fecha del contacto no puede ser anterior a la matrícula.');
    if (dto.asignaturaId) {
      const a = await tx.asignatura.findUnique({ where: { id: dto.asignaturaId }, select: { cursoId: true } });
      if (!a || a.cursoId !== m.curso.id || !(await tutorAlcanzaAsignatura(tx, actor.id, dto.asignaturaId))) throw noEncontrado('La asignatura no existe.');
    }
    const r = await tx.registroSeguimiento.create({
      data: {
        matriculaId: m.id,
        cursoId: m.curso.id,
        asignaturaId: dto.asignaturaId ?? null,
        autorId: actor.id,
        tipo: dto.tipo,
        medio: dto.medio ?? null,
        resultado: dto.resultado ?? null,
        fechaContacto: fecha,
        descripcion,
        reemplazaAId,
      },
      select: { id: true },
    });
    // Módulo 14 (§14.2, D-283): el contacto de tutoría y el seguimiento se avisan al estudiante; las observaciones internas, nunca.
    if (dto.tipo !== 'observacion') {
      await this.notificaciones.emitir({ tipo: 'seguimiento_registrado', claveEvento: `seguimiento.registrado:${r.id}`, recurso: 'registro_seguimiento', recursoId: r.id, datos: { registroId: r.id, matriculaId: m.id } }, tx);
    }
    return r.id;
  }

  private async cargarMatricula(cliente: Tx | PrismaService, matriculaId: string): Promise<MatriculaConCurso | null> {
    const m = await cliente.matricula.findUnique({ where: { id: matriculaId }, select: DATOS_MATRICULA });
    return m?.convocatoria.curso ? { ...m, curso: m.convocatoria.curso } : null;
  }

  /** El tutor solo alcanza matrículas de los cursos de su alcance; el resto no existe para él (404). */
  private async matriculaDeTutor(cliente: Tx | PrismaService, tutorId: string, matriculaId: string): Promise<MatriculaConCurso> {
    const m = await this.cargarMatricula(cliente, matriculaId);
    if (!m || !(await cursosDeTutor(cliente, tutorId)).has(m.curso.id)) throw noEncontrado('La matrícula no existe.');
    return m;
  }

  /** Alcance + D-284: matrícula no retirada y curso En curso o Finalizado; con el estado de la convocatoria y de la matrícula bloqueados. */
  private async matriculaEscribible(tx: Tx, tutorId: string, matriculaId: string): Promise<MatriculaConCurso> {
    const m = await this.matriculaDeTutor(tx, tutorId, matriculaId);
    const estadoConvocatoria: EstadoConvocatoria = await leerEstadoBloqueando(tx, m.convocatoria.id);
    const filas = await tx.$queryRaw<{ estado: string }[]>`SELECT estado::text AS estado FROM matriculas WHERE id = ${matriculaId} FOR SHARE`;
    if (filas[0]?.estado === 'retirada') throw conflicto('seguimiento-solo-lectura', 'La matrícula está retirada: el seguimiento es de solo lectura.');
    if (!cursoPermiteEscribir(estadoDeCurso(estadoConvocatoria))) throw conflicto('seguimiento-solo-lectura', 'En este estado del curso el seguimiento es de solo lectura.');
    return m;
  }

  private async listar(
    donde: Prisma.MatriculaWhereInput,
    incluirRetiradas: boolean,
    asignaturaId: string | undefined,
    conPrograma: boolean,
    opciones: OpcionesIndicadores,
    riesgo: { audiencia: AudienciaRiesgo; filtro?: (typeof NIVELES_FILTRO_RIESGO)[number] },
    paginacion?: { pagina: number; tamano: number },
  ) {
    const ahora = new Date();
    const where: Prisma.MatriculaWhereInput = { AND: [donde, { estado: { in: incluirRetiradas ? ['vigente', 'finalizada', 'retirada'] : ['vigente', 'finalizada'] } }] };
    const [total, matriculas] = await Promise.all([
      this.prisma.matricula.count({ where }),
      this.prisma.matricula.findMany({
        where,
        orderBy: [{ estudiante: { apellidos: 'asc' } }, { estudiante: { nombres: 'asc' } }, { id: 'asc' }],
        select: DATOS_MATRICULA,
        ...(paginacion && { skip: (paginacion.pagina - 1) * paginacion.tamano, take: paginacion.tamano }),
      }),
    ]);
    const ids = matriculas.map((m) => m.id);
    const [registros, compromisos] = await Promise.all([
      this.prisma.registroSeguimiento.groupBy({ by: ['matriculaId'], where: { matriculaId: { in: ids }, anuladoEn: null, ...(asignaturaId && { asignaturaId }) }, _count: { _all: true } }),
      this.prisma.compromiso.findMany({ where: { matriculaId: { in: ids }, estado: 'pendiente' }, select: { matriculaId: true, fechaLimite: true } }),
    ]);
    const nRegistros = new Map(registros.map((g) => [g.matriculaId, g._count._all]));
    const indicadores = await this.indicadores.deMatriculas(
      matriculas.flatMap((m) => (m.convocatoria.curso ? [{ matriculaId: m.id, cursoId: m.convocatoria.curso.id }] : [])),
      opciones,
      ahora,
    );
    const compromisosDe = agrupar(compromisos, (c) => c.matriculaId);
    const nombres = await nombresDeAsignaturas(this.prisma, matriculas.flatMap((m) => (m.convocatoria.curso ? [m.convocatoria.curso.id] : [])));
    const estudiantes = matriculas.flatMap((m) => {
      if (!m.convocatoria.curso) return [];
      const mc = { ...m, curso: m.convocatoria.curso };
      const propios = compromisosDe.get(m.id) ?? [];
      return [
        {
          matriculaId: m.id,
          estado: m.estado,
          estudiante: m.estudiante,
          curso: cursoResumen(mc),
          ...(conPrograma && { programa: m.convocatoria.programa, convocatoria: { id: m.convocatoria.id, nombre: m.convocatoria.nombre } }),
          conteos: {
            registros: nRegistros.get(m.id) ?? 0,
            compromisosPendientes: propios.length,
            compromisosVencidos: propios.filter((c) => estaVencido('pendiente', c.fechaLimite, ahora)).length,
          },
          indicadores: resumirIndicadores(indicadores.get(m.id)!),
          // D-415: el nivel según quien lee (el tutor, solo con sus asignaturas; la coordinación, sin puntos).
          riesgo: vistaRiesgo(m.riesgoActual, { audiencia: riesgo.audiencia, nombres, permitidas: opciones.asignaturasPermitidas?.(m.convocatoria.curso.id) ?? null, retirada: m.estado === 'retirada' }),
        },
      ];
    });
    // El tutor filtra sobre su nivel derivado; en la gestión el filtro ya se aplicó en la consulta (y `total` es el de la consulta).
    const filtrados = riesgo.filtro && riesgo.audiencia === 'tutor' ? estudiantes.filter((e) => nivelDeFiltro(e.riesgo) === riesgo.filtro) : estudiantes;
    return { estudiantes: filtrados, total: filtrados === estudiantes ? total : filtrados.length };
  }

  private async detalle(cliente: Tx | PrismaService, m: MatriculaConCurso, conPrograma: boolean, opciones: OpcionesIndicadores, quienNota: Quien | null) {
    const ahora = new Date();
    const [registros, compromisos] = await Promise.all([
      cliente.registroSeguimiento.findMany({ where: { matriculaId: m.id }, orderBy: [{ fechaContacto: 'desc' }, { id: 'asc' }], include: INCLUIR_REGISTRO }),
      cliente.compromiso.findMany({ where: { matriculaId: m.id }, orderBy: [{ fechaLimite: 'asc' }, { id: 'asc' }], include: INCLUIR_COMPROMISO }),
    ]);
    const estado = estadoDeCurso(m.convocatoria.estado);
    const indicadores = (await this.indicadores.deMatriculas([{ matriculaId: m.id, cursoId: m.curso.id }], opciones, ahora, cliente)).get(m.id)!;
    let notasProvisionales: Awaited<ReturnType<IndicadoresService['notasProvisionales']>> | undefined;
    if (quienNota) {
      const permitidas = opciones.asignaturasPermitidas?.(m.curso.id) ?? null;
      const delCurso = await cliente.asignatura.findMany({ where: { cursoId: m.curso.id }, orderBy: [{ orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }], select: { id: true, nombre: true } });
      notasProvisionales = await this.indicadores.notasProvisionales(quienNota, delCurso.filter((a) => !permitidas || permitidas.has(a.id)), m.id, ahora);
    }
    return {
      matricula: {
        id: m.id,
        estado: m.estado,
        matriculadaEn: fechaHoraVista(m.matriculadaEn),
        retiradaEn: m.retiradaEn ? fechaHoraVista(m.retiradaEn) : null,
        estudiante: m.estudiante,
        curso: cursoResumen(m),
        ...(conPrograma && { programa: m.convocatoria.programa, convocatoria: { id: m.convocatoria.id, nombre: m.convocatoria.nombre } }),
        // D-284: lo que se puede hacer hoy; la gestión nunca escribe (D-278).
        puedeEscribir: !conPrograma && m.estado !== 'retirada' && cursoPermiteEscribir(estado),
      },
      indicadores,
      // D-415: según quien lee. P4: las notas provisionales siguen ausentes para el coordinador.
      riesgo: vistaRiesgo(m.riesgoActual, {
        audiencia: quienNota?.tipo === 'tutor' ? 'tutor' : quienNota?.tipo === 'admin' ? 'administrador' : 'coordinador',
        nombres: await nombresDeAsignaturas(cliente, [m.curso.id]),
        permitidas: opciones.asignaturasPermitidas?.(m.curso.id) ?? null,
        retirada: m.estado === 'retirada',
      }),
      // P4: ausente para el coordinador.
      ...(notasProvisionales && { notasProvisionales }),
      registros: registros.map(vistaRegistro),
      compromisos: compromisos.map((c) => vistaCompromiso(c, ahora)),
    };
  }
}

/** Condición sobre la evaluación vigente para el filtro por nivel (gestión). «Sin calcular»: sin evaluación, con nivel nulo o matrícula retirada. */
export function dondeRiesgo(nivel: (typeof NIVELES_FILTRO_RIESGO)[number]): Prisma.MatriculaWhereInput {
  if (nivel === 'sin-calcular') return { OR: [{ estado: 'retirada' }, { riesgoActualId: null }, { riesgoActual: { nivel: null } }] };
  return { estado: { not: 'retirada' }, riesgoActual: { nivel } };
}

/** Nivel de una vista de riesgo como lo filtra el tutor. */
function nivelDeFiltro(r: { nivel: string | null }): string {
  return r.nivel ?? 'sin-calcular';
}

/** D-282: el tutor solo ve indicadores de las asignaturas que alcanza (todas con la asignación del curso completo); con filtro, solo esa. */
export function opcionesDeTutor(alcance: Awaited<ReturnType<typeof cursosDeTutor>>, asignaturaId?: string): OpcionesIndicadores {
  return {
    asignaturasPermitidas: (cursoId) => {
      const a = alcance.get(cursoId);
      if (asignaturaId) return new Set([asignaturaId]);
      return !a || a.completo ? null : new Set(a.asignaturaIds);
    },
  };
}

function etiquetaEstado(e: EstadoCompromiso): string {
  return { pendiente: 'pendiente', cumplido: 'cumplido', no_cumplido: 'no cumplido', cancelado: 'cancelado' }[e];
}

function textoDe(valor: string, campo: string, nombre: string): string {
  const limpio = valor.trim().replace(/[ \t]+/g, ' ');
  if (!limpio) throw solicitudIncorrecta(`${campo}-obligatoria`, `${nombre} es obligatoria.`);
  if (limpio.length > 2000) throw solicitudIncorrecta(`${campo}-larga`, `${nombre} no puede superar 2000 caracteres.`);
  return limpio;
}
