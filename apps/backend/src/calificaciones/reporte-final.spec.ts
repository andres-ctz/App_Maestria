import { inflateSync } from 'node:zlib';
import { generarReporteFinal, type DatosReporteFinal } from './reporte-final.js';

/** Texto del PDF: descomprime los flujos y decodifica las cadenas hexadecimales de las fuentes estándar. */
function textoDePdf(pdf: Buffer): string {
  let salida = '';
  for (const m of pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let contenido: string;
    try {
      contenido = inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1');
    } catch {
      contenido = m[1]!;
    }
    for (const h of contenido.matchAll(/<([0-9a-fA-F]+)>/g)) salida += Buffer.from(h[1]!, 'hex').toString('latin1');
    salida += '\n';
  }
  return salida;
}

const base = (aprobado: boolean): DatosReporteFinal => ({
  facultad: 'Facultad de Ciencias Administrativas',
  programa: 'Maestría en Gestión Pública',
  periodo: 'Período 2026-II',
  curso: 'Curso preparatorio de Gestión Pública',
  fechaInicio: new Date('2026-12-01T00:00:00Z'),
  fechaFin: new Date('2027-01-31T00:00:00Z'),
  estudiante: { nombres: 'Valeria', apellidos: 'Gutiérrez Ramos', identificacion: '9900000009' },
  asignaturas: [
    {
      nombre: 'Redacción académica',
      notaFinal: '84.40',
      aprobado: true,
      notaMinima: '70.00',
      cierre: { numero: 1, publicadoEn: new Date('2026-12-06T15:00:00Z') },
      detalle: [
        { titulo: 'Ensayo argumentativo', tipo: 'actividad', categoria: 'Tareas', puntos: '60.00', nota: '80.50', aporte: '48.3000' },
        { titulo: 'Examen parcial', tipo: 'evaluacion', categoria: 'Examen', puntos: '40.00', nota: '90.25', aporte: '36.1000' },
      ],
    },
  ],
  promedio: '84.40',
  aprobado,
  generadoEn: '07/12/2026 22:30',
  zona: 'America/Guayaquil',
});

describe('reporte final en PDF (D-388)', () => {
  it('genera un PDF válido con los textos clave, fechas DD/MM/AAAA y resultado en texto', async () => {
    const pdf = await generarReporteFinal(base(true), { nombre: 'Universidad de Prueba', unidad: 'Posgrado', textoDocumentos: null, logotipoPng: null });
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const t = textoDePdf(pdf);
    for (const esperado of ['Reporte final del curso', 'Universidad de Prueba', 'Gutiérrez Ramos', '9900000009', '01/12/2026 al 31/01/2027', 'Publicada v1, 06/12/2026', 'Ensayo argumentativo', '48,30', 'Promedio final: 84,40', 'Resultado del curso: Aprobado', 'Generado el 07/12/2026 22:30 (hora de Ecuador)']) {
      expect(t).toContain(esperado);
    }
  });

  it('un curso no aprobado dice «No aprobado»', async () => {
    const t = textoDePdf(await generarReporteFinal(base(false)));
    expect(t).toContain('Resultado del curso: No aprobado');
  });

  it('sin identidad institucional también se genera y los nombres muy largos pasan a varias líneas sin romper', async () => {
    const datos = base(true);
    datos.asignaturas[0]!.detalle[0]!.titulo = 'Actividad con un título extremadamente largo '.repeat(8);
    datos.asignaturas = Array.from({ length: 12 }, (_, i) => ({ ...datos.asignaturas[0]!, nombre: `Asignatura ${i + 1}` }));
    const pdf = await generarReporteFinal(datos);
    expect(pdf.subarray(-8).toString('latin1').trim().endsWith('%%EOF')).toBe(true);
    expect(textoDePdf(pdf)).toContain('Asignatura 12');
  });
});
