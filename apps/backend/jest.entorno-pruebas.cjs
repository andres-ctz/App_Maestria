/**
 * Con PRUEBAS_BD=true las pruebas de integración escriben en una base APARTE (DATABASE_URL_PRUEBAS), nunca en la de la app.
 * Se ejecuta antes de cargar cualquier módulo: fija DATABASE_URL a la base de pruebas y aborta si falta o coincide con la de la app.
 * Lo usan jest.configurar-entorno.cjs (setupFiles) y jest.limpieza-global.cjs.
 */
const fs = require('node:fs');
const dotenv = require('dotenv');

function prepararEntornoPruebas() {
  if (process.env.PRUEBAS_BD !== 'true') return;
  // Se leen los .env sin tocar process.env: así el valor de la app se conoce aunque el lanzador ya haya fijado DATABASE_URL a la base de pruebas.
  const leer = (ruta) => {
    try {
      return dotenv.parse(fs.readFileSync(ruta));
    } catch {
      return {};
    }
  };
  const raiz = leer('../../.env');
  const backend = leer('.env');
  const pruebas = (process.env.DATABASE_URL_PRUEBAS ?? backend.DATABASE_URL_PRUEBAS ?? raiz.DATABASE_URL_PRUEBAS)?.trim();
  if (!pruebas) {
    throw new Error('PRUEBAS_BD=true requiere DATABASE_URL_PRUEBAS (base aparte, p. ej. app_maestria_pruebas) en el .env de la raíz. Se aborta para no escribir en la base de la app.');
  }
  // Las suites recargan apps/backend/.env con override: una DATABASE_URL ahí volvería a apuntar a la base de la app.
  if (backend.DATABASE_URL && backend.DATABASE_URL.trim() !== pruebas) {
    throw new Error('Quita DATABASE_URL de apps/backend/.env: se toma del .env de la raíz. Con ella ahí las pruebas escribirían en la base de la app.');
  }
  // Se compara el nombre de la base (localhost/127.0.0.1 o el puerto omitido no cuentan como bases distintas).
  const base = (u) => {
    try {
      return decodeURIComponent(new URL(u).pathname.replace(/^\//, ''));
    } catch {
      return u;
    }
  };
  const delProceso = process.env.DATABASE_URL && process.env.DATABASE_URL !== pruebas ? process.env.DATABASE_URL : undefined;
  for (const app of [raiz.DATABASE_URL, delProceso]) {
    if (app && base(app) === base(pruebas)) {
      throw new Error('DATABASE_URL_PRUEBAS apunta a la misma base que DATABASE_URL. Usa una base distinta (app_maestria_pruebas) para no escribir en los datos de la app.');
    }
  }
  process.env.DATABASE_URL = pruebas;
}

module.exports = { prepararEntornoPruebas };
