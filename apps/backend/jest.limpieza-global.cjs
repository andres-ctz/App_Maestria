/**
 * Limpieza global de las pruebas de integración (módulo 14). Las suites crean actividades, evaluaciones, postulaciones, compromisos… y,
 * con ello, eventos de notificación que ellas no borran. Al terminar todas las suites (solo con PRUEBAS_BD=true) se eliminan los eventos
 * cuyo recurso ya no existe, junto con sus avisos y envíos. Un evento de un recurso que sigue existiendo no se toca.
 */
const dotenv = require('dotenv');
const { Client } = require('pg');

// Recurso del evento -> tabla donde vive (solo los recursos que emite el módulo 14).
const TABLAS = {
  actividad: 'actividades',
  asignacion_tutor: 'asignaciones_tutor',
  calificacion: 'calificaciones',
  calificacion_evaluacion: 'calificaciones_evaluacion',
  cierre_calificacion: 'cierres_calificacion',
  compromiso: 'compromisos',
  convocatoria: 'convocatorias',
  evaluacion: 'evaluaciones',
  intento_entrega: 'intentos_entrega',
  intento_evaluacion: 'intentos_evaluacion',
  matricula: 'matriculas',
  oferta_vacante: 'ofertas_vacante',
  pertenencia_grupo: 'pertenencias_grupo',
  postulacion: 'postulaciones',
  registro_seguimiento: 'registros_seguimiento',
};

module.exports = async function limpiezaGlobal() {
  if (process.env.PRUEBAS_BD !== 'true') return;
  dotenv.config({ path: '../../.env' });
  dotenv.config({ path: '.env', override: true });
  const cliente = new Client({ connectionString: process.env.DATABASE_URL });
  await cliente.connect();
  try {
    const huerfanos = Object.entries(TABLAS)
      .map(([recurso, tabla]) => `(e.recurso = '${recurso}' AND NOT EXISTS (SELECT 1 FROM ${tabla} t WHERE t.id = e.recurso_id))`)
      .join(' OR ');
    await cliente.query('BEGIN');
    await cliente.query(`CREATE TEMP TABLE eventos_huerfanos ON COMMIT DROP AS SELECT e.id FROM eventos_notificacion e WHERE ${huerfanos}`);
    await cliente.query('DELETE FROM envios_notificacion WHERE notificacion_id IN (SELECT n.id FROM notificaciones n WHERE n.evento_id IN (SELECT id FROM eventos_huerfanos))');
    await cliente.query('DELETE FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_huerfanos)');
    const { rowCount } = await cliente.query('DELETE FROM eventos_notificacion WHERE id IN (SELECT id FROM eventos_huerfanos)');
    await cliente.query('COMMIT');
    console.log(`Limpieza global: ${rowCount} eventos de notificación huérfanos eliminados.`);
  } catch (error) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    console.warn('Limpieza global de notificaciones:', error instanceof Error ? error.message : error);
  } finally {
    await cliente.end();
  }
};
