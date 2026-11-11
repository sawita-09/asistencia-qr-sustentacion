import { defineConfig, devices } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Pruebas de punta a punta contra la pila efímera que levanta
 * supabase/e2e/entorno_e2e.sh (Supabase + API + frontend con datos ficticios).
 * Las variables E2E_* salen de /tmp/asistencia-qr-e2e/entorno.env.
 */
const archivo = process.env.E2E_ENTORNO ?? '/tmp/asistencia-qr-e2e/entorno.env'
// Resultados junto al entorno elegido (otra carpeta si /tmp/asistencia-qr-e2e quedó de root).
const carpeta = dirname(archivo)
try {
  for (const linea of readFileSync(archivo, 'utf8').split('\n')) {
    const [clave, ...resto] = linea.split('=')
    if (clave && resto.length > 0 && !process.env[clave]) process.env[clave] = resto.join('=')
  }
} catch {
  // Sin el archivo: se exigen las variables en el entorno (lo comprueban las pruebas).
}

export default defineConfig({
  testDir: './e2e',
  // Las capturas de la ayuda (e2e/capturas/) tienen su propia configuración y no son pruebas.
  testIgnore: ['capturas/**'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Los artefactos van fuera del repositorio (y fuera del directorio que vigila Vite).
  reporter: [['list'], ['html', { open: 'never', outputFolder: `${carpeta}/informe` }]],
  outputDir: `${carpeta}/resultados`,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5174',
    locale: 'es-PE',
    timezoneId: 'America/Lima',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
