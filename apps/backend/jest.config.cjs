/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': ['ts-jest', { useESM: true, tsconfig: 'tsconfig.json' }],
  },
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  testEnvironment: 'node',
  // Borra los eventos de notificación huérfanos que dejan las suites de integración (solo con PRUEBAS_BD=true).
  globalTeardown: '<rootDir>/jest.limpieza-global.cjs',
  // Las suites de integración con base de datos (PRUEBAS_BD=true) superan los 5 s por defecto cuando corren en paralelo.
  testTimeout: 30_000,
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/main.ts',
    '!src/**/*.module.ts',
  ],
  coverageDirectory: './coverage',
};
