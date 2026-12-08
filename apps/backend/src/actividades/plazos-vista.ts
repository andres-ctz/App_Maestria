import type { Prisma } from '../generated/prisma/client.js';
import { estadoDeCurso } from '../cursos/estado.js';
import { gestionPlazos, type ModalidadActividad } from './reglas.js';
import { fechaHoraVista, resumenDeCurso, type CursoResumenActividades, type FechaHoraVista, type PersonaVista } from './vistas.js';

/**
 * Vista de las solicitudes de plazo, compartida por las actividades (§10, fase C) y las evaluaciones (§11, fase D, D-245): una
 * solicitud apunta a una actividad O a una evaluación, y «más tiempo» lleva minutos en lugar de fecha (D-246).
 */

export interface DestinatarioPlazoVista {
  tipo: 'estudiante' | 'grupo';
  matriculaId: string | null;
  grupoId: string | null;
  nombre: string;
}

export interface SolicitudPlazoVista {
  id: string;
  /** Una de las dos es nula (D-245). */
  actividad: { id: string; titulo: string; asignaturaId: string; modalidad: ModalidadActividad } | null;
  evaluacion: { id: string; titulo: string; asignaturaId: string } | null;
  asignatura: { id: string; nombre: string };
  curso: CursoResumenActividades;
  tipo: 'extension' | 'reapertura' | 'tiempo';
  alcance: 'todos' | 'seleccionados';
  /** Nulo solo en «más tiempo». */
  nuevaFecha: FechaHoraVista | null;
  /** Solo en «más tiempo» (D-246). */
  minutosAdicionales: number | null;
  motivo: string;
  /** Concesión directa del coordinador o administrador. */
  directa: boolean;
  estado: 'pendiente' | 'aprobada' | 'rechazada' | 'cancelada';
  solicitadoPor: PersonaVista;
  solicitadoEn: FechaHoraVista;
  resueltoPor: PersonaVista | null;
  resueltoEn: FechaHoraVista | null;
  motivoResolucion: string | null;
  /** Plazo general vigente justo antes de aprobar (nulo en «más tiempo»). */
  vencimientoAnterior: FechaHoraVista | null;
  canceladaEn: FechaHoraVista | null;
  origenCancelacion: 'usuario' | 'sistema' | null;
  /** Vacío si el alcance es «todos». */
  destinatarios: DestinatarioPlazoVista[];
  /** La pidió quien consulta (solo ella puede cancelarla, y solo si está pendiente). */
  propia: boolean;
  /** Acciones permitidas hoy a quien consulta (D-173, D-179); los permisos reales los valida el backend al escribir. */
  puedeCancelar: boolean;
  puedeAprobar: boolean;
  puedeRechazar: boolean;
}

export const seleccionPersona = { nombres: true, apellidos: true, correo: true } as const;

export const seleccionSolicitud = {
  id: true,
  tipo: true,
  alcance: true,
  nuevaFecha: true,
  minutosAdicionales: true,
  motivo: true,
  directa: true,
  estado: true,
  solicitadoPorId: true,
  solicitadoEn: true,
  resueltoEn: true,
  motivoResolucion: true,
  vencimientoAnterior: true,
  canceladoEn: true,
  origenCancelacion: true,
  solicitadoPor: { select: seleccionPersona },
  resueltoPor: { select: seleccionPersona },
  actividad: {
    select: {
      id: true,
      titulo: true,
      asignaturaId: true,
      modalidad: true,
      asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { estado: true } } } } } },
    },
  },
  evaluacion: {
    select: {
      id: true,
      titulo: true,
      asignaturaId: true,
      asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { estado: true } } } } } },
    },
  },
  destinatarios: {
    select: { matriculaId: true, grupoId: true, matricula: { select: { estudiante: { select: seleccionPersona } } }, grupo: { select: { nombre: true } } },
  },
} as const satisfies Prisma.SolicitudPlazoSelect;

export type FilaSolicitud = Prisma.SolicitudPlazoGetPayload<{ select: typeof seleccionSolicitud }>;

export const nombreDe = (p: { nombres: string; apellidos: string }) => `${p.apellidos} ${p.nombres}`;

export function vistaSolicitud(f: FilaSolicitud, usuarioId: string, gestion = false): SolicitudPlazoVista {
  const a = f.actividad ?? f.evaluacion;
  if (!a) throw new Error('La solicitud de plazo no tiene actividad ni evaluación.');
  const estadoConv = a.asignatura.curso.convocatoria.estado;
  const pendiente = f.estado === 'pendiente';
  const propia = f.solicitadoPorId === usuarioId;
  // D-179: En curso se pide, aprueba y rechaza; Suspendido solo permite rechazar (gestión) o cancelar la propia (tutor).
  const enCurso = gestionPlazos(estadoConv) === 'gestion';
  const suspendido = estadoDeCurso(estadoConv) === 'suspendido';
  return {
    id: f.id,
    actividad: f.actividad ? { id: f.actividad.id, titulo: f.actividad.titulo, asignaturaId: f.actividad.asignaturaId, modalidad: f.actividad.modalidad } : null,
    evaluacion: f.evaluacion ? { id: f.evaluacion.id, titulo: f.evaluacion.titulo, asignaturaId: f.evaluacion.asignaturaId } : null,
    asignatura: { id: a.asignatura.id, nombre: a.asignatura.nombre },
    curso: resumenDeCurso(a.asignatura.curso.id, a.asignatura.curso.nombre, a.asignatura.curso.convocatoria.estado),
    tipo: f.tipo,
    alcance: f.alcance,
    nuevaFecha: f.nuevaFecha ? fechaHoraVista(f.nuevaFecha) : null,
    minutosAdicionales: f.minutosAdicionales,
    motivo: f.motivo,
    directa: f.directa,
    estado: f.estado,
    solicitadoPor: f.solicitadoPor,
    solicitadoEn: fechaHoraVista(f.solicitadoEn),
    resueltoPor: f.resueltoPor,
    resueltoEn: f.resueltoEn ? fechaHoraVista(f.resueltoEn) : null,
    motivoResolucion: f.motivoResolucion,
    vencimientoAnterior: f.vencimientoAnterior ? fechaHoraVista(f.vencimientoAnterior) : null,
    canceladaEn: f.canceladoEn ? fechaHoraVista(f.canceladoEn) : null,
    origenCancelacion: f.origenCancelacion,
    destinatarios: f.destinatarios
      .map((d) => ({
        tipo: d.grupoId ? ('grupo' as const) : ('estudiante' as const),
        matriculaId: d.matriculaId,
        grupoId: d.grupoId,
        nombre: d.grupo?.nombre ?? (d.matricula ? nombreDe(d.matricula.estudiante) : '—'),
      }))
      .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es')),
    propia,
    puedeCancelar: !gestion && pendiente && propia && (enCurso || suspendido),
    puedeAprobar: gestion && pendiente && !propia && enCurso,
    puedeRechazar: gestion && pendiente && !propia && (enCurso || suspendido),
  };
}
