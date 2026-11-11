import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { type Page } from '@playwright/test'

import { expect, ingresar, test } from '../apoyo'

/**
 * Genera los PDF del manual de uso (F15e, N-189) desde la página /ayuda/manual de la pila
 * efímera, con el Chromium de Playwright. Se ejecuta aparte de la batería:
 *   npx playwright test --config e2e/capturas/playwright.config.ts manual.ts
 * Salida: /tmp/asistencia-qr-e2e/manual/*.pdf (o junto a E2E_ENTORNO; no se versionan).
 */
const CARPETA = `${dirname(process.env.E2E_ENTORNO ?? '/tmp/asistencia-qr-e2e/entorno.env')}/manual/`

const PERFILES = [
  ['completo', 'manual-completo'],
  ['admin', 'manual-administrador'],
  ['auxiliar', 'manual-auxiliar'],
  ['docente', 'manual-docente'],
] as const

async function guardarPdf(page: Page, archivo: string) {
  // Todas las capturas cargadas antes de imprimir.
  await page.waitForFunction(() =>
    [...document.images].every((i) => i.complete && i.naturalWidth > 0),
  )
  await page.emulateMedia({ media: 'print' })
  await page.pdf({
    path: `${CARPETA}${archivo}.pdf`,
    format: 'A4',
    printBackground: true,
    margin: { top: '18mm', right: '16mm', bottom: '18mm', left: '16mm' },
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate:
      '<div style="width:100%;font-size:9px;color:#666;text-align:center;font-family:sans-serif">' +
      'Asistencia QR · Manual de uso · Página <span class="pageNumber"></span> de <span class="totalPages"></span></div>',
  })
  await page.emulateMedia({ media: 'screen' })
}

test.describe.configure({ mode: 'serial' })

test('manuales del personal (administrador, con cada perfil)', async ({ page }) => {
  mkdirSync(CARPETA, { recursive: true })
  await ingresar(page, 'admin')
  for (const [perfil, archivo] of PERFILES) {
    await page.goto(`/ayuda/manual?rol=${perfil}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Manual de uso' })).toBeVisible()
    // La portada con los datos de la institución de la pila (ficticios).
    await expect(page.locator('header.portada').getByText(/Código modular/)).toBeVisible()
    await guardarPdf(page, archivo)
  }
})

test('manual para las familias (público, sin sesión)', async ({ page }) => {
  await page.goto('/ayuda/familias/manual')
  await expect(page.getByRole('heading', { level: 1, name: 'Manual de uso' })).toBeVisible()
  await guardarPdf(page, 'manual-familias')
})
