import PDFDocument from 'pdfkit';
import { NOMBRE_PRODUCTO_PREDETERMINADO } from '../comun/marca.js';
import { etiquetaZona } from '../comun/zona-horaria.js';
import { dibujarCabeceraInstitucional, type IdentidadDocumentos } from '../institucion/identidad.js';
import { formatoFecha } from '../matriculas/comprobante.js';

export interface DatosReporteFinal {
  facultad: string;
  programa: string;
  periodo: string;
  curso: string;
  /** Fechas de calendario (`@db.Date`, medianoche UTC); pueden faltar. */
  fechaInicio: Date | null;
  fechaFin: Date | null;
  estudiante: { nombres: string; apellidos: string; identificacion: string };
  asignaturas: Array<{
    nombre: string;
    notaFinal: string;
    aprobado: boolean;
    notaMinima: string;
    cierre: { numero: number; publicadoEn: Date | null };
    detalle: Array<{ titulo: string | null; tipo: string | null; categoria: string | null; puntos: string | null; nota: string | null; aporte: string | null }>;
  }>;
  /** Promedio final con 2 decimales (D-387). */
  promedio: string;
  aprobado: boolean;
  /** «DD/MM/AAAA HH:mm» en la zona institucional. */
  generadoEn: string;
  zona: string;
}

const MARGEN = 56;
const TAMANO = 9;
const RELLENO = 3;

/** Número con dos decimales y coma decimal (85,50); `—` si falta. */
const numero = (v: string | null | undefined) => (v === null || v === undefined ? '—' : Number(v).toFixed(2).replace('.', ','));
const resultado = (aprobado: boolean) => (aprobado ? 'Aprobado' : 'No aprobado');
const fechaDia = (d: Date | null) => (d ? formatoFecha(d, 'UTC') : '—');

/**
 * Reporte final del curso en PDF (§12.8; D-388, D-420): A4, Helvetica, sin código QR. Cabecera institucional, datos del curso y del
 * estudiante, el detalle de cada asignatura (actividades y evaluaciones con puntos, nota y aporte), el promedio final y el resultado.
 * El resultado se escribe en texto («Aprobado» / «No aprobado»), no solo con color.
 */
export async function generarReporteFinal(datos: DatosReporteFinal, institucion?: IdentidadDocumentos): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGEN,
    bufferPages: true,
    info: { Title: 'Reporte final del curso', Author: institucion?.nombre ?? NOMBRE_PRODUCTO_PREDETERMINADO, Subject: datos.curso },
  });
  const trozos: Buffer[] = [];
  doc.on('data', (t: Buffer) => trozos.push(t));
  const terminado = new Promise<Buffer>((resolver, rechazar) => {
    doc.on('end', () => resolver(Buffer.concat(trozos)));
    doc.on('error', rechazar);
  });

  const ancho = doc.page.width - MARGEN * 2;
  const limite = () => doc.page.height - MARGEN - 24;
  const asegurar = (alto: number) => {
    if (doc.y + alto > limite()) doc.addPage();
  };

  doc.y = institucion ? dibujarCabeceraInstitucional(doc, institucion, MARGEN, MARGEN, ancho) : MARGEN;
  doc.font('Helvetica-Bold').fontSize(18).fillColor('#000000').text('Reporte final del curso', MARGEN, doc.y, { width: ancho, align: 'center' });
  doc.moveDown(0.8);

  const dato = (clave: string, valor: string) => {
    asegurar(16);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827').text(`${clave}: `, MARGEN, doc.y, { continued: true, width: ancho });
    doc.font('Helvetica').text(valor, { width: ancho });
  };
  dato('Facultad', datos.facultad);
  dato('Programa', datos.programa);
  dato('Período', datos.periodo);
  dato('Curso', datos.curso);
  dato('Fechas del curso', `${fechaDia(datos.fechaInicio)} al ${fechaDia(datos.fechaFin)}`);
  dato('Estudiante', `${datos.estudiante.nombres} ${datos.estudiante.apellidos}`);
  dato('Identificación', datos.estudiante.identificacion);

  // Columnas del detalle de cada asignatura.
  const anchos = [ancho - 3 * 62, 62, 62, 62];
  const x0 = (i: number) => MARGEN + anchos.slice(0, i).reduce((a, b) => a + b, 0);
  const altoFila = (textos: string[], negrita: boolean) => {
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(TAMANO);
    return Math.max(...textos.map((t, i) => doc.heightOfString(t, { width: anchos[i]! - RELLENO * 2 })), TAMANO) + RELLENO * 2;
  };
  const fila = (textos: string[], negrita: boolean, fondo?: string) => {
    const alto = altoFila(textos, negrita);
    asegurar(alto);
    const y = doc.y;
    if (fondo) doc.save().rect(MARGEN, y, ancho, alto).fill(fondo).restore();
    doc.fillColor('#111827').font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(TAMANO);
    textos.forEach((t, i) => doc.text(t, x0(i) + RELLENO, y + RELLENO, { width: anchos[i]! - RELLENO * 2, align: i === 0 ? 'left' : 'right' }));
    doc.save().lineWidth(0.3).strokeColor('#9ca3af').moveTo(MARGEN, y + alto).lineTo(MARGEN + ancho, y + alto).stroke().restore();
    doc.y = y + alto;
  };

  for (const a of datos.asignaturas) {
    doc.moveDown(1);
    asegurar(70);
    const publicada = `Publicada v${a.cierre.numero}${a.cierre.publicadoEn ? `, ${formatoFecha(a.cierre.publicadoEn, datos.zona)}` : ''}`;
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#000000').text(a.nombre, MARGEN, doc.y, { width: ancho });
    doc.font('Helvetica').fontSize(TAMANO).fillColor('#374151').text(`${publicada} · Nota mínima ${numero(a.notaMinima)}`, MARGEN, doc.y, { width: ancho });
    doc.moveDown(0.4);
    fila(['Actividad o evaluación', 'Puntos', 'Nota', 'Aporte'], true, '#e5e7eb');
    for (const d of a.detalle) {
      const nombre = `${d.titulo ?? 'Elemento'}${d.categoria ? ` (${d.categoria})` : ''}`;
      fila([nombre, numero(d.puntos), numero(d.nota), numero(d.aporte)], false);
    }
    asegurar(20);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827').text(`Nota final de la asignatura: ${numero(a.notaFinal)} · ${resultado(a.aprobado)}`, MARGEN, doc.y + 4, { width: ancho });
  }

  asegurar(60);
  doc.moveDown(1.5);
  doc.save().lineWidth(0.8).strokeColor('#111827').moveTo(MARGEN, doc.y).lineTo(MARGEN + ancho, doc.y).stroke().restore();
  doc.moveDown(0.5);
  doc.font('Helvetica-Bold').fontSize(13).fillColor('#000000').text(`Promedio final: ${numero(datos.promedio)}`, MARGEN, doc.y, { width: ancho });
  doc.text(`Resultado del curso: ${resultado(datos.aprobado)}`, MARGEN, doc.y, { width: ancho });
  doc.font('Helvetica').fontSize(8).fillColor('#4b5563').moveDown(0.4).text('El promedio es el promedio simple de las notas finales de las asignaturas. El curso se aprueba solo si todas las asignaturas alcanzan la nota mínima.', MARGEN, doc.y, { width: ancho });

  // Pie en todas las páginas: se escribe sobre el margen inferior sin provocar otra página.
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    const inferior = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor('#4b5563').text(`Generado el ${datos.generadoEn} (${etiquetaZona()}) · Página ${i - start + 1} de ${count}`, MARGEN, doc.page.height - MARGEN + 6, { width: ancho, height: 9, align: 'center', ellipsis: true });
    if (institucion?.textoDocumentos) doc.text(institucion.textoDocumentos, MARGEN, doc.page.height - MARGEN + 16, { width: ancho, height: 9, align: 'center', ellipsis: true });
    doc.page.margins.bottom = inferior;
  }
  doc.end();
  return terminado;
}
