import { ETIQUETA_ESTADO_CURSO, estadoDeCurso, type EstadoCurso } from '../cursos/estado.js';
import type { EstadoConvocatoria } from '../generated/prisma/client.js';
import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import type { Disponibilidad } from './reglas.js';

export type { FechaHoraVista };
export { fechaHoraVista };

export interface CursoResumenActividades {
  id: string;
  nombre: string;
  estado: EstadoCurso;
  estadoEtiqueta: string;
}

export function resumenDeCurso(id: string, nombre: string, estadoConvocatoria: EstadoConvocatoria): CursoResumenActividades {
  const estado = estadoDeCurso(estadoConvocatoria);
  return { id, nombre, estado, estadoEtiqueta: ETIQUETA_ESTADO_CURSO[estado] };
}

export interface PersonaVista {
  nombres: string;
  apellidos: string;
  correo: string;
}

export interface ArchivoVista {
  archivoId: string;
  nombre: string;
  formato: string;
  tipoMime: string;
  tamano: number;
}

export interface AdjuntoVista extends ArchivoVista {
  vigente: boolean;
  agregadoEn: string;
  retiradoEn: string | null;
}

export interface IntentoVista {
  id: string;
  numero: number;
  enviadoEn: FechaHoraVista;
  /** Quién cargó el intento (en una actividad grupal puede ser cualquier integrante, D-138). */
  enviadoPor: PersonaVista;
  comentario: string | null;
  plazoAplicado: FechaHoraVista;
  archivos: ArchivoVista[];
  /** Fotografía de los integrantes del grupo al enviar (vacía en las actividades individuales). */
  integrantes: PersonaVista[];
}

export interface ConjuntoResumen {
  id: string;
  nombre: string;
  archivado: boolean;
}

export type { Disponibilidad };

export const porNombre = (a: PersonaVista, b: PersonaVista) => a.apellidos.localeCompare(b.apellidos, 'es') || a.nombres.localeCompare(b.nombres, 'es');

export const persona = (p: { nombres: string; apellidos: string }) => `${p.nombres} ${p.apellidos}`;

/** Selección de un intento con todo lo que muestra la vista. */
export const seleccionIntento = {
  id: true,
  numero: true,
  enviadoEn: true,
  comentario: true,
  plazoAplicado: true,
  enviadoPor: { select: { nombres: true, apellidos: true, correo: true } },
  archivos: {
    orderBy: { orden: 'asc' },
    select: { archivo: { select: { id: true, nombreOriginal: true, formato: true, tipoMime: true, tamano: true } } },
  },
  integrantes: { select: { matricula: { select: { estudiante: { select: { nombres: true, apellidos: true, correo: true } } } } } },
} as const;

interface FilaIntento {
  id: string;
  numero: number;
  enviadoEn: Date;
  comentario: string | null;
  plazoAplicado: Date;
  enviadoPor: PersonaVista;
  archivos: { archivo: { id: string; nombreOriginal: string; formato: string; tipoMime: string; tamano: number } }[];
  integrantes: { matricula: { estudiante: PersonaVista } }[];
}

export function intentoVista(i: FilaIntento): IntentoVista {
  return {
    id: i.id,
    numero: i.numero,
    enviadoEn: fechaHoraVista(i.enviadoEn),
    enviadoPor: { nombres: i.enviadoPor.nombres, apellidos: i.enviadoPor.apellidos, correo: i.enviadoPor.correo },
    comentario: i.comentario,
    plazoAplicado: fechaHoraVista(i.plazoAplicado),
    archivos: i.archivos.map((a) => ({ archivoId: a.archivo.id, nombre: a.archivo.nombreOriginal, formato: a.archivo.formato, tipoMime: a.archivo.tipoMime, tamano: a.archivo.tamano })),
    integrantes: i.integrantes
      .map((x) => ({ nombres: x.matricula.estudiante.nombres, apellidos: x.matricula.estudiante.apellidos, correo: x.matricula.estudiante.correo }))
      .sort(porNombre),
  };
}
