import { defineConfig, devices } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Toma las capturas de la ayuda (F15b, N-187) contra la pila efímera de
 * supabase/e2e/entorno_e2e.sh, con datos FICTICIOS. No forma parte de la batería:
 *   cd frontend && npx playwright test --config e2e/capturas/playwright.config.ts
 */
const archivo = process.env.E2E_ENTORNO ?? '/tmp/asistencia-qr-e2e/entorno.env'
const carpeta = dirname(archivo)
try {
  for (const linea of readFileSync(archivo, 'utf8').split('\n')) {
    const [clave, ...resto] = linea.split('=')
    if (clave && resto.length > 0 && !process.env[clave]) process.env[clave] = resto.join('=')
  }
} catch {
  // Sin el archivo: se exigen las variables en el entorno.
}

export default defineConfig({
  testDir: '.',
  // `tomar.ts` captura las pantallas clave; `manual.ts` genera los PDF del manual (F15e).
  testMatch: ['tomar.ts', 'manual.ts'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: `${carpeta}/capturas-resultados`,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5174',
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    // Escala 1: PNG livianos y nítidos en la computadora.
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 1,
      },
    },
  ],
})
