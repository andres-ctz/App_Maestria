import { Prisma } from '../generated/prisma/client.js';
import { canonico, CRITERIOS_RIESGO_VIGENTES, CRITERIOS_V1, evaluarAsignatura, explicacionGenericaAsignatura, nivelDeAsignaturas, porcentajeDeProgreso, type DatosRiesgoAsignatura } from './riesgo.js';
import { vistaRiesgo } from './riesgo-vista.js';

const d = (n: number | string) => new Prisma.Decimal(n);

/** Una asignatura de 100 puntos con plan completo: `evaluados` y `obtenidos` en puntos; lo demás queda por evaluar. */
function asig(evaluados: number | string, obtenidos: number | string, extra: Partial<DatosRiesgoAsignatura> = {}): DatosRiesgoAsignatura {
  return {
    asignaturaId: 'a1',
    planCompleto: true,
    totalPuntos: d(100),
    evaluados: d(evaluados),
    obtenidos: d(obtenidos),
    noEvaluados: d(100).minus(evaluados),
    cierrePublicado: null,
    notaMinima: 70,
    ...extra,
  };
}

describe('Riesgo académico v1 «puntos alcanzables» (D-389…D-397)', () => {
  it('los criterios vigentes son los v1 y llevan su versión', () => {
    expect(CRITERIOS_RIESGO_VIGENTES).toBe(CRITERIOS_V1);
    expect(CRITERIOS_V1.version).toBe('v1-puntos-alcanzables');
  });

  describe('nivel de una asignatura', () => {
    it.each([
      // Sacando 0 en lo evaluado, el máximo alcanzable es 100 − evaluados.
      ['31', '0', 'alto', '69.00'],
      ['30.01', '0', 'alto', '69.99'],
      ['30', '0', 'medio', '70.00'],
      ['29.99', '0', 'medio', '70.01'],
      ['20', '5', 'medio', '85.00'],
      ['50', '35', 'bajo', '85.00'],
    ])('%s puntos evaluados, %s obtenidos → %s (máximo alcanzable %s)', (evaluados, obtenidos, nivel, alcanzable) => {
      expect(evaluarAsignatura(asig(evaluados, obtenidos))).toMatchObject({ nivel, alcanzable });
    });

    it('69,99 de máximo alcanzable es Alto y 70 exacto no lo es', () => {
      expect(evaluarAsignatura(asig('30.01', '0')).nivel).toBe('alto');
      expect(evaluarAsignatura(asig('30.01', '0')).alcanzable).toBe('69.99');
      expect(evaluarAsignatura(asig('30', '0')).nivel).not.toBe('alto');
      expect(evaluarAsignatura(asig('30', '0')).alcanzable).toBe('70.00');
    });

    it('el máximo alcanzable se redondea como la nota final: 69,995 llega a 70 y no es Alto (D-396)', () => {
      const r = evaluarAsignatura(asig('30.005', '0', { noEvaluados: d('69.995') }));
      expect(r.alcanzable).toBe('70.00');
      expect(r.nivel).not.toBe('alto');
    });

    it('con menos del 15 % evaluado no es Medio: es Bajo con «pocos datos» (14,99 contra 15)', () => {
      const poco = evaluarAsignatura(asig('14.99', '0'));
      expect(poco).toMatchObject({ nivel: 'bajo', pocosDatos: true });
      const justo = evaluarAsignatura(asig('15', '0'));
      expect(justo).toMatchObject({ nivel: 'medio', pocosDatos: false });
    });

    it('sin nada evaluado es Bajo con pocos datos', () => {
      expect(evaluarAsignatura(asig('0', '0'))).toMatchObject({ nivel: 'bajo', pocosDatos: true, alcanzable: '100.00' });
    });

    it('rendimiento en lo evaluado: 70 % exacto es Bajo y por debajo es Medio, con decimales exactos', () => {
      expect(evaluarAsignatura(asig('50', '35')).nivel).toBe('bajo');
      expect(evaluarAsignatura(asig('50', '34.99')).nivel).toBe('medio');
      expect(evaluarAsignatura(asig('50', '34.9999')).nivel).toBe('medio');
      expect(evaluarAsignatura(asig('50', '50')).nivel).toBe('bajo');
    });

    it('«Sin entrega» y «No rendida» (0 con puntos evaluados) bajan el rendimiento y el máximo alcanzable', () => {
      // 40 puntos evaluados, todos en 0 (Sin entrega): máximo 60 → Alto.
      expect(evaluarAsignatura(asig('40', '0')).nivel).toBe('alto');
    });

    it('plan incompleto o con puntos liberados pendientes es «Sin calcular»', () => {
      const r = evaluarAsignatura(asig('50', '0', { planCompleto: false }));
      expect(r).toMatchObject({ nivel: 'sin-calcular', alcanzable: null, planCompleto: false });
    });

    it('con el cierre publicado manda su resultado: no aprobada es Alto y aprobada es Bajo (D-397)', () => {
      expect(evaluarAsignatura(asig('100', '65', { cierrePublicado: { aprobado: false } }))).toMatchObject({ nivel: 'alto', cierre: 'no-aprobada' });
      expect(evaluarAsignatura(asig('100', '70', { cierrePublicado: { aprobado: true } }))).toMatchObject({ nivel: 'bajo', cierre: 'aprobada', pocosDatos: false });
      // Aunque los puntos dijeran otra cosa.
      expect(evaluarAsignatura(asig('10', '0', { cierrePublicado: { aprobado: true } })).nivel).toBe('bajo');
    });

    it('usa la nota mínima guardada en los datos, no un 70 fijo', () => {
      expect(evaluarAsignatura(asig('50', '35', { notaMinima: 80 })).nivel).toBe('medio');
    });
  });

  describe('nivel del curso', () => {
    it('es el peor de sus asignaturas calculables, ignorando las «Sin calcular»', () => {
      const r = CRITERIOS_V1.evaluar({ asignaturas: [asig('50', '50', { asignaturaId: 'a1' }), asig('50', '30', { asignaturaId: 'a2' }), asig('50', '0', { asignaturaId: 'a3', planCompleto: false })] });
      expect(r.nivel).toBe('medio');
      expect(r.indicadores.asignaturas.map((a) => [a.asignaturaId, a.nivel])).toEqual([['a1', 'bajo'], ['a2', 'medio'], ['a3', 'sin-calcular']]);
      const alto = CRITERIOS_V1.evaluar({ asignaturas: [asig('50', '50', { asignaturaId: 'a1' }), asig('50', '0', { asignaturaId: 'a2' })] });
      expect(alto.nivel).toBe('alto');
    });

    it('todas «Sin calcular» (o sin asignaturas): nivel nulo', () => {
      expect(CRITERIOS_V1.evaluar({ asignaturas: [asig('0', '0', { planCompleto: false })] }).nivel).toBeNull();
      expect(CRITERIOS_V1.evaluar({ asignaturas: [] }).nivel).toBeNull();
    });

    it('es determinista, no depende del orden de entrada y su explicación no lleva notas ni puntos', () => {
      const datos = { asignaturas: [asig('50', '30', { asignaturaId: 'b' }), asig('20', '20', { asignaturaId: 'a' })] };
      const x = CRITERIOS_V1.evaluar(datos);
      expect(CRITERIOS_V1.evaluar(datos)).toEqual(x);
      expect(CRITERIOS_V1.evaluar({ asignaturas: [...datos.asignaturas].reverse() })).toEqual(x);
      expect(x.explicacion).not.toMatch(/\d/);
    });

    it('el progreso suma solo las asignaturas con plan completo (D-416)', () => {
      const r = CRITERIOS_V1.evaluar({ asignaturas: [asig('40', '30', { asignaturaId: 'a' }), asig('10', '5', { asignaturaId: 'b', planCompleto: false })] });
      expect(r.indicadores.progreso).toEqual({ evaluados: '40.00', total: '100.00' });
      expect(porcentajeDeProgreso(r.indicadores.progreso)).toBe(40);
      expect(porcentajeDeProgreso({ evaluados: '0.00', total: '0.00' })).toBeNull();
      expect(porcentajeDeProgreso({ evaluados: '33.33', total: '100.00' })).toBe(33.3);
    });

    it('«pocos datos» del curso solo si todas las calculables lo son', () => {
      expect(nivelDeAsignaturas([evaluarAsignatura(asig('10', '10', { asignaturaId: 'a' }))]).pocosDatos).toBe(true);
      expect(nivelDeAsignaturas([evaluarAsignatura(asig('10', '10', { asignaturaId: 'a' })), evaluarAsignatura(asig('50', '50', { asignaturaId: 'b' }))]).pocosDatos).toBe(false);
    });
  });

  it('`canonico` ordena las claves a todos los niveles (jsonb reordena las claves)', () => {
    expect(JSON.stringify(canonico({ b: 1, a: { d: [{ z: 1, y: 2 }], c: 3 } }))).toBe('{"a":{"c":3,"d":[{"y":2,"z":1}]},"b":1}');
  });
});

describe('Lectura del riesgo según quién lee (D-415)', () => {
  const calc = CRITERIOS_V1.evaluar({ asignaturas: [asig('50', '50', { asignaturaId: 'a1' }), asig('40', '0', { asignaturaId: 'a2' })] });
  const fila = { nivel: calc.nivel, indicadores: JSON.parse(JSON.stringify(calc.indicadores)) as unknown, versionCriterios: CRITERIOS_V1.version, calculadoEn: new Date('2026-12-07T15:00:00Z') };
  const nombres = new Map([
    ['a1', 'Fundamentos'],
    ['a2', 'Métodos'],
  ]);

  it('el estudiante y la administración ven nivel, puntos y progreso; la coordinación, nivel y explicación sin puntos', () => {
    const est = vistaRiesgo(fila, { audiencia: 'estudiante', nombres });
    expect(est).toMatchObject({ estado: 'evaluado', nivel: 'alto', progreso: { puntosEvaluados: '90.00', puntosTotales: '200.00', porcentaje: 45 } });
    expect(est.asignaturas.map((a) => [a.nombre, a.nivel, a.puntos?.obtenidos])).toEqual([['Fundamentos', 'bajo', '50.0000'], ['Métodos', 'alto', '0.0000']]);
    expect(vistaRiesgo(fila, { audiencia: 'administrador', nombres }).progreso).toBeDefined();
    const coord = vistaRiesgo(fila, { audiencia: 'coordinador', nombres });
    expect(coord.nivel).toBe('alto');
    expect(coord.progreso).toBeUndefined();
    expect(coord.asignaturas.every((a) => a.puntos === undefined)).toBe(true);
    expect(JSON.stringify(coord)).not.toMatch(/"(obtenidos|evaluados|maximoAlcanzable|noEvaluados|puntos)"/);
  });

  it('el tutor recibe el nivel derivado SOLO de sus asignaturas y nada de las demás', () => {
    const solo = vistaRiesgo(fila, { audiencia: 'tutor', nombres, permitidas: new Set(['a1']) });
    expect(solo.nivel).toBe('bajo');
    expect(solo.asignaturas.map((a) => a.nombre)).toEqual(['Fundamentos']);
    expect(solo.progreso).toBeUndefined();
    expect(JSON.stringify(solo)).not.toContain('Métodos');
    expect(vistaRiesgo(fila, { audiencia: 'tutor', nombres, permitidas: new Set(['a2']) }).nivel).toBe('alto');
    expect(vistaRiesgo(fila, { audiencia: 'tutor', nombres, permitidas: new Set() })).toMatchObject({ estado: 'sin-calcular', nivel: null });
  });

  it('sin evaluación, retirada o con nivel nulo: «Sin calcular»', () => {
    expect(vistaRiesgo(null, { audiencia: 'estudiante', nombres })).toMatchObject({ estado: 'sin-calcular', nivel: null, asignaturas: [] });
    expect(vistaRiesgo(fila, { audiencia: 'administrador', nombres, retirada: true })).toMatchObject({ estado: 'sin-calcular', nivel: null });
    const nula = CRITERIOS_V1.evaluar({ asignaturas: [asig('0', '0', { planCompleto: false })] });
    expect(vistaRiesgo({ ...fila, nivel: null, indicadores: JSON.parse(JSON.stringify(nula.indicadores)) }, { audiencia: 'administrador', nombres })).toMatchObject({ estado: 'sin-calcular', nivel: null });
  });

  it('D-424: la coordinación recibe una explicación genérica por nivel (sin cierre ni «aprobada») y el tutor parcial no ve vigencia ni versión', () => {
    const conCierre = CRITERIOS_V1.evaluar({ asignaturas: [asig('50', '50', { asignaturaId: 'a1', cierrePublicado: { aprobado: true } }), asig('40', '0', { asignaturaId: 'a2', cierrePublicado: { aprobado: false } })] });
    const f = { nivel: conCierre.nivel, indicadores: JSON.parse(JSON.stringify(conCierre.indicadores)) as unknown, versionCriterios: CRITERIOS_V1.version, calculadoEn: new Date('2026-12-07T15:00:00Z') };
    const coord = vistaRiesgo(f, { audiencia: 'coordinador', nombres });
    expect(coord.asignaturas.map((a) => [a.nivel, a.explicacion])).toEqual([
      ['bajo', explicacionGenericaAsignatura('bajo')],
      ['alto', explicacionGenericaAsignatura('alto')],
    ]);
    expect(JSON.stringify(coord)).not.toMatch(/resultado publicado|aprobada/i);
    // El estudiante y la administración sí ven el motivo.
    expect(vistaRiesgo(f, { audiencia: 'administrador', nombres }).asignaturas.map((a) => a.explicacion).join(' ')).toMatch(/resultado publicado/);
    // Tutor con todo el curso: vigencia y versión; con una parte: nulos (D-424).
    expect(vistaRiesgo(f, { audiencia: 'tutor', nombres, permitidas: new Set(['a1', 'a2']) })).toMatchObject({ version: CRITERIOS_V1.version, vigenteDesde: expect.any(Object) });
    expect(vistaRiesgo(f, { audiencia: 'tutor', nombres, permitidas: new Set(['a1']) })).toMatchObject({ version: null, vigenteDesde: null });
  });
});
