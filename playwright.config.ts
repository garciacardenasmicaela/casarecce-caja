import { defineConfig, devices } from '@playwright/test';

/**
 * Pruebas de punta a punta: abren la caja en un navegador de verdad y la usan como una persona.
 * Se corren con:  npm run e2e
 * Necesitan una cuenta de prueba habilitada en caja_cuentas (ver e2e/README.md).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false, // comparten la misma cuenta y la misma base
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env['E2E_URL'] ?? 'http://localhost:4200',
    locale: 'es-AR',
    timezoneId: 'America/Argentina/Tucuman',
    viewport: { width: 1366, height: 800 },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 800 } } }],
  webServer: process.env['E2E_URL']
    ? undefined
    : { command: 'npm start', url: 'http://localhost:4200', reuseExistingServer: true, timeout: 120_000 },
});
