/** `pnpm test:bd`: migra la base de pruebas (DATABASE_URL_PRUEBAS) y ejecuta la suite completa con BD, en serie. Acepta filtros: pnpm test:bd escenario-demo. */
const { spawnSync } = require('node:child_process');
process.env.PRUEBAS_BD = 'true';
require('./jest.entorno-pruebas.cjs').prepararEntornoPruebas();
const ejecutar = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', env: process.env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
ejecutar('pnpm', ['exec', 'prisma', 'migrate', 'deploy']);
ejecutar('node', ['--experimental-vm-modules', './node_modules/jest/bin/jest.js', '--config', 'jest.config.cjs', '--runInBand', ...process.argv.slice(2)]);
