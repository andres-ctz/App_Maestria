import type { AdjuntoVista } from '../actividades/vistas.js';
import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import type { Prisma } from '../generated/prisma/client.js';
import { configAdjuntos, respondidaDe, resumirPuntos, type ConfigAdjuntos, type PuntosDePregunta, type ResumenDePuntos, type TipoPregunta } from './reglas.js';

/**
 * Lectura común de la revisión de un intento finalizado (fase B): las preguntas con su respuesta, adjuntos y puntuación manual, y de ahí
 * los puntos efectivos (D-194, D-199). Las usan la consulta del tutor y de la administración, la calificación y la vista del estudiante.
 */

const num = (d: Prisma.Decimal | number | null | undefined): number | null => (d === null || d === undefined ? null : Number(d));

export const seleccionAdjuntoRespuesta = {
  orderBy: { subidoEn: 'asc' as const },
  select: { vigente: true, subidoEn: true, retiradoEn: true, archivo: { select: { id: true, nombreOriginal: true, formato: true, tipoMime: true, tamano: true } } },
} as const;

/** Lo mínimo para puntuar un intento (sin textos ni adjuntos): sirve a las listas y a la calificación. */
export const seleccionPuntos = {
  puntos: true,
  versionPregunta: { select: { tipo: true } },
  respuesta: { select: { puntosObtenidos: true } },
  puntuacion: { select: { puntos: true } },
} as const satisfies Prisma.PreguntaIntentoSelect;

/** Lista de intentos: lo necesario para puntuar y contar las respondidas (la respuesta incluye el texto y los adjuntos vigentes). */
export const seleccionPreguntaLista = {
  puntos: true,
  versionPregunta: { select: { tipo: true } },
  respuesta: { select: { opcionesElegidas: true, texto: true, puntosObtenidos: true, archivos: { where: { vigente: true }, select: { id: true } } } },
  puntuacion: { select: { puntos: true } },
} as const satisfies Prisma.PreguntaIntentoSelect;

export type FilaLista = Prisma.PreguntaIntentoGetPayload<{ select: typeof seleccionPreguntaLista }>;

export function respondidasDe(preguntas: FilaLista[]): number {
  return preguntas.filter((p) => respondidaDe(p.versionPregunta.tipo, p.respuesta ? { opcionesElegidas: p.respuesta.opcionesElegidas, texto: p.respuesta.texto, adjuntosVigentes: p.respuesta.archivos.length } : null)).length;
}

export interface FilaPuntos {
  puntos: Prisma.Decimal;
  respuesta: { puntosObtenidos: Prisma.Decimal | null } | null;
  puntuacion: { puntos: Prisma.Decimal } | null;
}

export function puntosDeFila(p: FilaPuntos): PuntosDePregunta {
  return { puntos: Number(p.puntos), manual: num(p.puntuacion?.puntos), automatico: num(p.respuesta?.puntosObtenidos) };
}

export function resumenDeIntento(preguntas: FilaPuntos[]): ResumenDePuntos {
  return resumirPuntos(preguntas.map(puntosDeFila));
}

/** Selección completa de una pregunta de un intento para la revisión. */
export const seleccionPreguntaRevision = {
  id: true,
  ordenMostrado: true,
  puntos: true,
  obligatoria: true,
  ordenOpciones: true,
  grupoAzar: { select: { id: true, nombre: true, orden: true } },
  respuesta: {
    select: {
      opcionesElegidas: true,
      texto: true,
      correcta: true,
      puntosObtenidos: true,
      guardadoEn: true,
      archivos: seleccionAdjuntoRespuesta,
    },
  },
  puntuacion: {
    select: {
      puntos: true,
      tipo: true,
      comentario: true,
      version: true,
      actualizadoEn: true,
      revisadoPor: { select: { nombres: true, apellidos: true } },
      versiones: {
        orderBy: { version: 'desc' as const },
        select: { version: true, tipo: true, cambiadoEn: true, motivo: true, antes: true, despues: true, cambiadoPor: { select: { nombres: true, apellidos: true } } },
      },
    },
  },
  versionPregunta: {
    select: {
      enunciado: true,
      tipo: true,
      respuestaModelo: true,
      permiteAdjuntos: true,
      formatosAdjuntos: true,
      tamanoMaximoMb: true,
      maxAdjuntos: true,
      opciones: { select: { id: true, orden: true, texto: true, correcta: true } },
    },
  },
} as const satisfies Prisma.PreguntaIntentoSelect;

export type FilaRevision = Prisma.PreguntaIntentoGetPayload<{ select: typeof seleccionPreguntaRevision }>;

export interface AdjuntoRespuestaVista extends AdjuntoVista {
  subidoEn: string;
}

export type FilaAdjunto = NonNullable<FilaRevision['respuesta']>['archivos'][number];

export function adjuntoRespuestaVista(a: FilaAdjunto): AdjuntoRespuestaVista {
  return {
    archivoId: a.archivo.id,
    nombre: a.archivo.nombreOriginal,
    formato: a.archivo.formato,
    tipoMime: a.archivo.tipoMime,
    tamano: a.archivo.tamano,
    vigente: a.vigente,
    agregadoEn: a.subidoEn.toISOString(),
    subidoEn: a.subidoEn.toISOString(),
    retiradoEn: a.retiradoEn?.toISOString() ?? null,
  };
}

export interface PuntuacionVista {
  puntos: number;
  tipo: 'revision' | 'ajuste';
  comentario: string | null;
  version: number;
  revisadaPor: string;
  actualizadaEn: FechaHoraVista;
}

export interface CambioPuntuacionVista {
  version: number;
  tipo: 'revision' | 'ajuste';
  cambiadoEn: FechaHoraVista;
  cambiadoPor: string;
  motivo: string | null;
  puntosAntes: number | null;
  puntosDespues: number;
  comentario: string | null;
}

export interface PreguntaRevisionVista {
  /** Id de la pregunta del intento: es el que va en la ruta de la puntuación. */
  id: string;
  ordenMostrado: number;
  tipo: TipoPregunta;
  enunciado: string;
  puntos: number;
  obligatoria: boolean;
  /** Fase C: grupo al azar del que salió la pregunta en este intento (nulo = pregunta fija). */
  grupo: { id: string; nombre: string | null; orden: number } | null;
  respondida: boolean;
  /** Acierto automático de las cerradas; nulo en las abiertas. */
  correcta: boolean | null;
  /** Puntos automáticos del cierre: nulo en una abierta respondida (por revisar). */
  puntosObtenidos: number | null;
  /** Manual si existe; si no, el automático; nulo = pendiente de revisión. */
  puntosEfectivos: number | null;
  pendiente: boolean;
  elegidas: string[];
  opciones: { id: string; orden: number; texto: string; correcta: boolean }[];
  /** Solo las abiertas. */
  texto: string | null;
  adjuntos: AdjuntoRespuestaVista[];
  adjuntosPermitidos: ConfigAdjuntos | null;
  respuestaModelo: string | null;
  puntuacion: PuntuacionVista | null;
  historial: CambioPuntuacionVista[];
}

const nombreDe = (p: { nombres: string; apellidos: string }) => `${p.nombres} ${p.apellidos}`;

export function preguntaRevisionVista(p: FilaRevision): PreguntaRevisionVista {
  const tipo = p.versionPregunta.tipo;
  const porId = new Map(p.versionPregunta.opciones.map((o) => [o.id, o]));
  const elegidas = p.respuesta?.opcionesElegidas ?? [];
  const adjuntos = (p.respuesta?.archivos ?? []).map(adjuntoRespuestaVista);
  const efectivos = p.puntuacion ? Number(p.puntuacion.puntos) : num(p.respuesta?.puntosObtenidos);
  return {
    id: p.id,
    ordenMostrado: p.ordenMostrado,
    tipo,
    enunciado: p.versionPregunta.enunciado,
    puntos: Number(p.puntos),
    obligatoria: p.obligatoria,
    grupo: p.grupoAzar,
    respondida: respondidaDe(tipo, { opcionesElegidas: elegidas, texto: p.respuesta?.texto, adjuntosVigentes: adjuntos.filter((a) => a.vigente).length }),
    correcta: p.respuesta?.correcta ?? null,
    puntosObtenidos: num(p.respuesta?.puntosObtenidos),
    puntosEfectivos: efectivos,
    pendiente: efectivos === null,
    elegidas,
    opciones: p.ordenOpciones.map((id) => porId.get(id)).filter((o): o is NonNullable<typeof o> => !!o),
    texto: p.respuesta?.texto ?? null,
    adjuntos,
    adjuntosPermitidos: configAdjuntos(p.versionPregunta),
    respuestaModelo: p.versionPregunta.respuestaModelo,
    puntuacion: p.puntuacion
      ? { puntos: Number(p.puntuacion.puntos), tipo: p.puntuacion.tipo, comentario: p.puntuacion.comentario, version: p.puntuacion.version, revisadaPor: nombreDe(p.puntuacion.revisadoPor), actualizadaEn: fechaHoraVista(p.puntuacion.actualizadoEn) }
      : null,
    historial: (p.puntuacion?.versiones ?? []).map((v) => {
      const antes = (v.antes ?? null) as { puntos?: number } | null;
      const despues = v.despues as { puntos: number; comentario?: string | null };
      return { version: v.version, tipo: v.tipo, cambiadoEn: fechaHoraVista(v.cambiadoEn), cambiadoPor: nombreDe(v.cambiadoPor), motivo: v.motivo, puntosAntes: antes?.puntos ?? null, puntosDespues: despues.puntos, comentario: despues.comentario ?? null };
    }),
  };
}
