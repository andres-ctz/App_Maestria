import type { EstadoConvocatoria } from '../generated/prisma/client.js';
import { ETIQUETA_ESTADO } from '../convocatorias/convocatorias.service.js';
import { ETIQUETA_ASIGNACION, ETIQUETA_CATALOGO, ETIQUETA_MATRICULA, ETIQUETA_POSTULACION, opcionesDe } from './etiquetas.js';

/**
 * Reportes de §17.1 (D-345…D-356). `DEFINICIONES` es un `Record` sobre `TIPOS_REPORTE`: un reporte nuevo no compila
 * hasta que se decide su alcance (quién lo ve) y sus columnas. Aquí no hay datos ni reglas de negocio.
 */
export const TIPOS_REPORTE = [
  'programas',
  'convocatorias',
  'postulaciones',
  'documentos-pendientes',
  'admisiones',
  'listas-espera',
  'matriculas',
  'cursos',
  'estudiantes',
  'actividades',
  'evaluaciones',
  'calificaciones',
  'seguimiento',
  'riesgos',
  'tutores',
] as const;
export type TipoReporte = (typeof TIPOS_REPORTE)[number];

export const esTipoReporte = (valor: string): valor is TipoReporte => (TIPOS_REPORTE as readonly string[]).includes(valor);

export type TipoColumna = 'texto' | 'fecha' | 'fechaHora' | 'entero' | 'nota' | 'estado';
export interface Columna {
  clave: string;
  etiqueta: string;
  tipo: TipoColumna;
}

export type ClaveFiltro = 'programaId' | 'convocatoriaId' | 'periodoId' | 'facultadId' | 'cursoId' | 'asignaturaId' | 'estado' | 'resultado' | 'desde' | 'hasta' | 'incluirRetiradas';
export type TipoFiltro = 'programa' | 'convocatoria' | 'periodo' | 'facultad' | 'curso' | 'asignatura' | 'estado' | 'fecha' | 'booleano';
export interface FiltroDefinicion {
  clave: ClaveFiltro;
  etiqueta: string;
  tipo: TipoFiltro;
  /** Solo en los filtros de lista cerrada (`estado`, `resultado`). */
  opciones?: { valor: string; etiqueta: string }[];
}

export type Ambito = 'gestion' | 'tutor';
export type GrupoReporte = 'admision' | 'academico' | 'seguimiento' | 'personal';

export interface Definicion {
  titulo: string;
  descripcion: string;
  grupo: GrupoReporte;
  /** Gestión: administración y coordinación (según `rolesGestion`); tutor: solo lo suyo (D-356). */
  ambitos: Ambito[];
  rolesGestion: ('administrador' | 'coordinador')[];
  /** Motivo (pendiente de definición institucional) por el que la coordinación no tiene el reporte, si `rolesGestion` no la incluye. */
  motivoSinCoordinacion?: string;
  columnas: Columna[];
  filtros: FiltroDefinicion[];
  /** Avisos de «Pendiente de definición institucional» que el frontend muestra con el reporte. */
  pendientes: string[];
  /** Si el reporte tiene filas exportables (la exportación es la fase D; el riesgo es solo un aviso). */
  exportable: boolean;
  /** Si lleva el número de identificación (D-351): nunca en el ámbito del tutor. */
  incluyeIdentificacion: boolean;
}

const c = (clave: string, etiqueta: string, tipo: TipoColumna = 'texto'): Columna => ({ clave, etiqueta, tipo });
const f = (clave: ClaveFiltro, etiqueta: string, tipo: TipoFiltro, opciones?: { valor: string; etiqueta: string }[]): FiltroDefinicion => ({ clave, etiqueta, tipo, ...(opciones && { opciones }) });

const PROGRAMA = f('programaId', 'Programa', 'programa');
const CONVOCATORIA = f('convocatoriaId', 'Convocatoria', 'convocatoria');
const CURSO = f('cursoId', 'Curso', 'curso');
const ASIGNATURA = f('asignaturaId', 'Asignatura', 'asignatura');
const PERSONA = [c('apellidos', 'Apellidos'), c('nombres', 'Nombres'), c('identificacion', 'Identificación')];

export const PENDIENTE_COORDINACION_CALIFICACIONES = 'Papel de la coordinación en calificaciones: pendiente de definición institucional.';

/** Columnas que el tutor no recibe aunque tenga el reporte: sin comparaciones con otros tutores (D-356). */
const COLUMNAS_SOLO_GESTION: Partial<Record<TipoReporte, string[]>> = { cursos: ['tutores'] };

/** Columnas que ve cada ámbito: el tutor nunca recibe el número de identificación (D-351, §2.3) ni las de `COLUMNAS_SOLO_GESTION`. */
export function columnasVisibles(tipo: TipoReporte, tutor: boolean): Columna[] {
  const ocultas = COLUMNAS_SOLO_GESTION[tipo] ?? [];
  return DEFINICIONES[tipo].columnas.filter((col) => !(tutor && (col.clave === 'identificacion' || ocultas.includes(col.clave))));
}

const ESTADOS_CONVOCATORIA = opcionesDe(ETIQUETA_ESTADO as Record<EstadoConvocatoria, string>);
const ESTADOS_POSTULACION_REPORTE = ['recibida', 'en_revision', 'pendiente_correccion', 'validada', 'admitida', 'no_admitida', 'lista_espera'] as const;

export const RESULTADOS_ADMISION = ['admitida', 'no_admitida', 'lista_espera'] as const;

export const DEFINICIONES: Record<TipoReporte, Definicion> = {
  programas: {
    titulo: 'Programas',
    descripcion: 'Programas con su facultad, modalidad, períodos, coordinación vigente y convocatorias por estado.',
    grupo: 'admision',
    ambitos: ['gestion'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      c('codigo', 'Código'),
      c('nombre', 'Programa'),
      c('facultad', 'Facultad'),
      c('estado', 'Estado', 'estado'),
      c('modalidad', 'Modalidad'),
      c('duracion', 'Duración'),
      c('periodos', 'Períodos asociados', 'entero'),
      c('coordinadores', 'Coordinación activa'),
      c('convocatorias', 'Convocatorias', 'entero'),
      c('convocatoriasPorEstado', 'Convocatorias por estado'),
    ],
    filtros: [f('facultadId', 'Facultad', 'facultad'), f('estado', 'Estado', 'estado', opcionesDe(ETIQUETA_CATALOGO))],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: false,
  },
  convocatorias: {
    titulo: 'Convocatorias',
    descripcion: 'Convocatorias con sus fechas, cupos y postulaciones por estado.',
    grupo: 'admision',
    ambitos: ['gestion'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      c('codigoPrograma', 'Código del programa'),
      c('programa', 'Programa'),
      c('periodo', 'Período'),
      c('nombre', 'Convocatoria'),
      c('estado', 'Estado', 'estado'),
      c('apertura', 'Apertura de postulaciones', 'fecha'),
      c('cierre', 'Cierre de postulaciones', 'fecha'),
      c('cupos', 'Cupos', 'entero'),
      c('postulaciones', 'Postulaciones', 'entero'),
      c('recibidas', 'Recibidas', 'entero'),
      c('enRevision', 'En revisión', 'entero'),
      c('pendientesCorreccion', 'Pendientes de corrección', 'entero'),
      c('validadas', 'Validadas', 'entero'),
      c('admitidas', 'Admitidas', 'entero'),
      c('noAdmitidas', 'No admitidas', 'entero'),
      c('listaEspera', 'En lista de espera', 'entero'),
      c('cuposAsignados', 'Cupos asignados', 'entero'),
      c('cuposReservados', 'Cupos reservados por ofertas', 'entero'),
      c('cuposDisponibles', 'Cupos disponibles', 'entero'),
    ],
    filtros: [
      PROGRAMA,
      f('periodoId', 'Período', 'periodo'),
      f('estado', 'Estado', 'estado', ESTADOS_CONVOCATORIA),
      f('desde', 'Apertura desde', 'fecha'),
      f('hasta', 'Apertura hasta', 'fecha'),
    ],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: false,
  },
  postulaciones: {
    titulo: 'Postulaciones',
    descripcion: 'Postulaciones enviadas (sin borradores) con su estado y el avance de los documentos obligatorios.',
    grupo: 'admision',
    ambitos: ['gestion'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      ...PERSONA,
      c('correo', 'Correo'),
      c('programa', 'Programa'),
      c('convocatoria', 'Convocatoria'),
      c('estado', 'Estado', 'estado'),
      c('enviadaEn', 'Enviada', 'fechaHora'),
      c('documentosAprobados', 'Documentos obligatorios aprobados', 'entero'),
      c('documentosObligatorios', 'Documentos obligatorios', 'entero'),
    ],
    filtros: [
      PROGRAMA,
      CONVOCATORIA,
      f('estado', 'Estado', 'estado', opcionesDe(ETIQUETA_POSTULACION, ESTADOS_POSTULACION_REPORTE)),
      f('desde', 'Enviada desde', 'fecha'),
      f('hasta', 'Enviada hasta', 'fecha'),
    ],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: true,
  },
  'documentos-pendientes': {
    titulo: 'Documentos pendientes',
    descripcion: 'Documentos obligatorios sin archivo, sin revisar o rechazados en postulaciones recibidas, en revisión o pendientes de corrección.',
    grupo: 'admision',
    ambitos: ['gestion'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      ...PERSONA,
      c('programa', 'Programa'),
      c('convocatoria', 'Convocatoria'),
      c('estadoPostulacion', 'Estado de la postulación', 'estado'),
      c('requisito', 'Documento obligatorio'),
      c('situacion', 'Situación', 'estado'),
      c('ultimaRevision', 'Última revisión', 'fechaHora'),
    ],
    filtros: [PROGRAMA, CONVOCATORIA],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: true,
  },
  admisiones: {
    titulo: 'Admisiones',
    descripcion: 'Resultado de admisión de cada postulación (admitida, no admitida o en lista de espera) y estado de los cupos de su convocatoria.',
    grupo: 'admision',
    ambitos: ['gestion'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      c('programa', 'Programa'),
      c('convocatoria', 'Convocatoria'),
      ...PERSONA,
      c('resultado', 'Resultado', 'estado'),
      c('fecha', 'Fecha del resultado', 'fechaHora'),
      c('responsable', 'Responsable'),
      c('origenCupo', 'Origen del cupo'),
      c('cupos', 'Cupos de la convocatoria', 'entero'),
      c('cuposAsignados', 'Cupos asignados', 'entero'),
      c('cuposReservados', 'Cupos reservados por ofertas', 'entero'),
      c('cuposDisponibles', 'Cupos disponibles', 'entero'),
    ],
    filtros: [
      PROGRAMA,
      CONVOCATORIA,
      f('resultado', 'Resultado', 'estado', opcionesDe(ETIQUETA_POSTULACION, RESULTADOS_ADMISION)),
      f('desde', 'Resultado desde', 'fecha'),
      f('hasta', 'Resultado hasta', 'fecha'),
    ],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: true,
  },
  'listas-espera': {
    titulo: 'Listas de espera',
    descripcion: 'Posición de cada postulación en la lista de espera, con su oferta de vacante pendiente y las anteriores.',
    grupo: 'admision',
    ambitos: ['gestion'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      c('programa', 'Programa'),
      c('convocatoria', 'Convocatoria'),
      c('posicion', 'Posición', 'entero'),
      ...PERSONA,
      c('validadaEn', 'Validada', 'fechaHora'),
      c('ofertaPendiente', 'Oferta pendiente', 'estado'),
      c('fechaLimite', 'Fecha límite de la oferta', 'fecha'),
      c('ofertasRechazadas', 'Ofertas rechazadas', 'entero'),
      c('ofertasVencidas', 'Ofertas vencidas', 'entero'),
      c('ofertasAnuladas', 'Ofertas anuladas', 'entero'),
    ],
    filtros: [PROGRAMA, CONVOCATORIA],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: true,
  },
  matriculas: {
    titulo: 'Matrículas',
    descripcion: 'Matrículas con su estado y las fechas de registro, retiro y finalización.',
    grupo: 'admision',
    ambitos: ['gestion'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      ...PERSONA,
      c('correo', 'Correo'),
      c('programa', 'Programa'),
      c('convocatoria', 'Convocatoria'),
      c('estado', 'Estado', 'estado'),
      c('matriculadaEn', 'Matriculada', 'fechaHora'),
      c('retiradaEn', 'Retirada', 'fechaHora'),
      c('finalizadaEn', 'Finalizada', 'fechaHora'),
    ],
    filtros: [
      PROGRAMA,
      CONVOCATORIA,
      f('estado', 'Estado', 'estado', opcionesDe(ETIQUETA_MATRICULA)),
      f('desde', 'Matriculada desde', 'fecha'),
      f('hasta', 'Matriculada hasta', 'fecha'),
    ],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: true,
  },
  cursos: {
    titulo: 'Cursos',
    descripcion: 'Cursos con su estructura, matrículas por estado y tutores activos.',
    grupo: 'academico',
    ambitos: ['gestion', 'tutor'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      c('programa', 'Programa'),
      c('periodo', 'Período'),
      c('curso', 'Curso'),
      c('estado', 'Estado', 'estado'),
      c('modulos', 'Módulos', 'entero'),
      c('asignaturas', 'Asignaturas', 'entero'),
      c('matriculasVigentes', 'Matrículas vigentes', 'entero'),
      c('matriculasFinalizadas', 'Matrículas finalizadas', 'entero'),
      c('matriculasRetiradas', 'Matrículas retiradas', 'entero'),
      c('tutores', 'Tutores activos', 'entero'),
    ],
    filtros: [
      PROGRAMA,
      f('periodoId', 'Período', 'periodo'),
      f('estado', 'Estado', 'estado', [
        { valor: 'en_preparacion', etiqueta: 'En preparación' },
        { valor: 'en_curso', etiqueta: 'En curso' },
        { valor: 'finalizado', etiqueta: 'Finalizado' },
        { valor: 'suspendido', etiqueta: 'Suspendido' },
        { valor: 'cancelado', etiqueta: 'Cancelado' },
      ]),
    ],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: false,
  },
  estudiantes: {
    titulo: 'Estudiantes',
    descripcion: 'Estudiantes matriculados con su curso, estado de matrícula y asignaturas.',
    grupo: 'academico',
    ambitos: ['gestion', 'tutor'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [...PERSONA, c('correo', 'Correo'), c('programa', 'Programa'), c('curso', 'Curso'), c('estadoMatricula', 'Matrícula', 'estado'), c('asignaturas', 'Asignaturas')],
    filtros: [PROGRAMA, CONVOCATORIA, CURSO, f('incluirRetiradas', 'Incluir retiradas', 'booleano')],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: true,
  },
  actividades: {
    titulo: 'Actividades',
    descripcion: 'Actividades por asignatura con sus entregas recibidas, por revisar, calificadas y sin entrega.',
    grupo: 'academico',
    ambitos: ['gestion', 'tutor'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      c('curso', 'Curso'),
      c('asignatura', 'Asignatura'),
      c('actividad', 'Actividad'),
      c('modalidad', 'Modalidad'),
      c('estado', 'Estado', 'estado'),
      c('apertura', 'Apertura', 'fechaHora'),
      c('cierre', 'Cierre', 'fechaHora'),
      c('entregasRecibidas', 'Entregas recibidas', 'entero'),
      c('porRevisar', 'Por revisar', 'entero'),
      c('calificadas', 'Calificadas', 'entero'),
      c('sinEntrega', 'Sin entrega', 'entero'),
      c('ponderacion', 'Ponderación'),
    ],
    filtros: [CURSO, ASIGNATURA, f('estado', 'Estado', 'estado', [{ valor: 'borrador', etiqueta: 'Borrador' }, { valor: 'publicada', etiqueta: 'Publicada' }])],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: false,
  },
  evaluaciones: {
    titulo: 'Evaluaciones',
    descripcion: 'Evaluaciones por asignatura con intentos y estadísticas; provisionales mientras no estén publicadas.',
    grupo: 'academico',
    ambitos: ['gestion', 'tutor'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      c('curso', 'Curso'),
      c('asignatura', 'Asignatura'),
      c('evaluacion', 'Evaluación'),
      c('estado', 'Estado', 'estado'),
      c('apertura', 'Apertura', 'fechaHora'),
      c('cierre', 'Cierre', 'fechaHora'),
      c('intentosFinalizados', 'Intentos finalizados', 'entero'),
      c('porRevisar', 'Por revisar', 'entero'),
      c('promedio', 'Promedio', 'nota'),
      c('masAlta', 'Nota más alta', 'nota'),
      c('masBaja', 'Nota más baja', 'nota'),
      c('aprobados', 'Aprobados', 'entero'),
      c('noAprobados', 'No aprobados', 'entero'),
      c('noRendidas', 'No rendidas', 'entero'),
      c('provisional', 'Estadística'),
    ],
    filtros: [CURSO, ASIGNATURA, f('estado', 'Estado', 'estado', [{ valor: 'borrador', etiqueta: 'Borrador' }, { valor: 'publicada', etiqueta: 'Publicada' }])],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: false,
  },
  calificaciones: {
    titulo: 'Calificaciones',
    descripcion: 'Nota de cada estudiante por asignatura, con su situación (provisional, cerrada o publicada).',
    grupo: 'academico',
    ambitos: ['gestion', 'tutor'],
    rolesGestion: ['administrador'],
    motivoSinCoordinacion: PENDIENTE_COORDINACION_CALIFICACIONES,
    columnas: [
      c('curso', 'Curso'),
      c('asignatura', 'Asignatura'),
      c('apellidos', 'Apellidos'),
      c('nombres', 'Nombres'),
      c('nota', 'Nota', 'nota'),
      c('aprobado', 'Aprobado', 'estado'),
      c('situacion', 'Situación', 'estado'),
      c('resultadoCurso', 'Resultado del curso'),
    ],
    filtros: [
      CURSO,
      ASIGNATURA,
      f('estado', 'Situación', 'estado', [
        { valor: 'provisional', etiqueta: 'Provisional' },
        { valor: 'cerrada', etiqueta: 'Cerrada' },
        { valor: 'publicada', etiqueta: 'Publicada' },
      ]),
    ],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: false,
  },
  seguimiento: {
    titulo: 'Seguimiento académico',
    descripcion: 'Contactos, compromisos e indicadores factuales por estudiante.',
    grupo: 'seguimiento',
    ambitos: ['gestion', 'tutor'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      c('apellidos', 'Apellidos'),
      c('nombres', 'Nombres'),
      c('curso', 'Curso'),
      c('contactos', 'Contactos', 'entero'),
      c('seguimientos', 'Seguimientos', 'entero'),
      c('compromisosPendientes', 'Compromisos pendientes', 'entero'),
      c('compromisosVencidos', 'Compromisos vencidos', 'entero'),
      c('compromisosCumplidos', 'Compromisos cumplidos', 'entero'),
      c('compromisosNoCumplidos', 'Compromisos no cumplidos', 'entero'),
      c('ultimoContacto', 'Último contacto', 'fechaHora'),
      c('actividadesVencidasSinEntrega', 'Actividades vencidas sin entrega', 'entero'),
      c('notasBajoMinimo', 'Notas bajo el mínimo', 'entero'),
      c('notasBajoMinimoProvisionales', 'De ellas, provisionales', 'entero'),
    ],
    filtros: [PROGRAMA, CURSO, f('incluirRetiradas', 'Incluir retiradas', 'booleano')],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: false,
  },
  riesgos: {
    titulo: 'Riesgos',
    descripcion: 'Nivel de riesgo académico por estudiante, con las asignaturas en riesgo y la explicación, según tu alcance.',
    grupo: 'seguimiento',
    ambitos: ['gestion', 'tutor'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      c('apellidos', 'Apellidos'),
      c('nombres', 'Nombres'),
      c('curso', 'Curso'),
      c('nivel', 'Nivel de riesgo', 'estado'),
      c('asignaturasEnRiesgo', 'Asignaturas en riesgo'),
      c('explicacion', 'Explicación'),
      c('vigenteDesde', 'Vigente desde', 'fechaHora'),
    ],
    filtros: [
      PROGRAMA,
      CURSO,
      f('estado', 'Nivel de riesgo', 'estado', [
        { valor: 'alto', etiqueta: 'Alto' },
        { valor: 'medio', etiqueta: 'Medio' },
        { valor: 'bajo', etiqueta: 'Bajo' },
        { valor: 'sin-calcular', etiqueta: 'Sin calcular' },
      ]),
      f('incluirRetiradas', 'Incluir retiradas', 'booleano'),
    ],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: false,
  },
  tutores: {
    titulo: 'Tutores y asignaciones',
    descripcion: 'Asignaciones de tutores a cursos y asignaturas con su estado y fechas.',
    grupo: 'personal',
    ambitos: ['gestion', 'tutor'],
    rolesGestion: ['administrador', 'coordinador'],
    columnas: [
      c('tutor', 'Tutor'),
      c('correo', 'Correo'),
      c('curso', 'Curso'),
      c('asignatura', 'Asignatura'),
      c('estado', 'Estado', 'estado'),
      c('desde', 'Desde', 'fecha'),
      c('hasta', 'Hasta', 'fecha'),
    ],
    filtros: [PROGRAMA, CURSO, f('estado', 'Estado', 'estado', opcionesDe(ETIQUETA_ASIGNACION))],
    pendientes: [],
    exportable: true,
    incluyeIdentificacion: false,
  },
};

