import { DEFINICIONES, TIPOS_REPORTE, columnasVisibles, esTipoReporte } from './definiciones.js';
import { ACCIONES_AUDITORIA, RECURSOS_AUDITORIA } from '../auditoria/catalogo.js';

describe('definiciones de los reportes (§17.1)', () => {
  it('los 15 reportes del Documento Maestro tienen definición', () => {
    expect(TIPOS_REPORTE).toHaveLength(15);
    expect(Object.keys(DEFINICIONES).sort()).toEqual([...TIPOS_REPORTE].sort());
    expect(esTipoReporte('matriculas')).toBe(true);
    expect(esTipoReporte('inventado')).toBe(false);
    expect(esTipoReporte('constructor')).toBe(false);
  });

  it('cada definición tiene título, ámbitos, columnas sin repetir y filtros válidos', () => {
    for (const tipo of TIPOS_REPORTE) {
      const d = DEFINICIONES[tipo];
      expect([tipo, d.titulo.length > 3]).toEqual([tipo, true]);
      expect(d.ambitos.length).toBeGreaterThan(0);
      const claves = d.columnas.map((c) => c.clave);
      expect(new Set(claves).size).toBe(claves.length);
      const filtros = d.filtros.map((x) => x.clave);
      expect(new Set(filtros).size).toBe(filtros.length);
      // Si hay `desde`, hay `hasta`, y viceversa.
      expect(filtros.includes('desde')).toBe(filtros.includes('hasta'));
      // Un reporte exportable tiene columnas.
      if (d.exportable) expect(d.columnas.length).toBeGreaterThan(0);
    }
    // D-421: el reporte de riesgos ya es exportable y no trae puntos ni notas.
    expect(DEFINICIONES.riesgos.exportable).toBe(true);
    expect(DEFINICIONES.riesgos.pendientes).toEqual([]);
    expect(DEFINICIONES.riesgos.columnas.map((c) => c.clave)).toEqual(['apellidos', 'nombres', 'curso', 'nivel', 'asignaturasEnRiesgo', 'explicacion', 'vigenteDesde']);
  });

  it('minimización (D-351): ninguna columna es dato sensible y la identificación nunca llega al tutor', () => {
    const prohibidas = /telefono|direccion|nacimiento|emergencia|contrasena|token|hash|codigo(?!Programa)|ip$|agente|observacion|retroalimentacion|motivo/i;
    for (const tipo of TIPOS_REPORTE) {
      const d = DEFINICIONES[tipo];
      for (const col of d.columnas) expect([tipo, col.clave, prohibidas.test(col.clave) && !(tipo === 'programas' && col.clave === 'codigo')]).toEqual([tipo, col.clave, false]);
      const conIdentificacion = d.columnas.some((col) => col.clave === 'identificacion');
      expect([tipo, d.incluyeIdentificacion]).toEqual([tipo, conIdentificacion]);
      // El tutor, aunque tenga el reporte, no recibe la columna de identificación.
      expect(columnasVisibles(tipo, true).some((col) => col.clave === 'identificacion')).toBe(false);
      expect(columnasVisibles(tipo, false).some((col) => col.clave === 'identificacion')).toBe(conIdentificacion);
    }
  });

  it('la coordinación no tiene el reporte de calificaciones mientras el pendiente P4 siga abierto (D-354)', () => {
    expect(DEFINICIONES.calificaciones.rolesGestion).toEqual(['administrador']);
    expect(DEFINICIONES.calificaciones.motivoSinCoordinacion).toContain('pendiente de definición institucional');
    expect(DEFINICIONES.calificaciones.pendientes).toEqual([]);
  });

  it('la exportación se audita con la acción y el recurso catalogados (D-353)', () => {
    expect(ACCIONES_AUDITORIA['reporte.exportado']).toEqual({ categoria: 'reportes', etiqueta: 'Reporte exportado' });
    expect(RECURSOS_AUDITORIA.reporte.ambito).toBe('explicito');
  });
});
