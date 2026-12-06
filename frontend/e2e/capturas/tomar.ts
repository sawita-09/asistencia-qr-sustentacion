import { fileURLToPath } from 'node:url'

import { type Page } from '@playwright/test'

import { activarFamilia, ENTORNO, expect, ingresar, registrarFamilia, test } from '../apoyo'

/**
 * Capturas de las pantallas clave de la ayuda (F15b, N-187), con los datos FICTICIOS de la
 * pila efímera. Guarda los PNG en public/capturas/ (ver su LEEME.md). Se ejecuta aparte de
 * la batería: npx playwright test --config e2e/capturas/playwright.config.ts
 */
const CARPETA = fileURLToPath(new URL('../../public/capturas/', import.meta.url))
const MARCA = Date.now().toString(36)

async function capturar(page: Page, nombre: string, completa = false) {
  // Sin animaciones ni cursores parpadeando; la pantalla quieta antes de capturar.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.waitForTimeout(300)
  const destino = `${CARPETA}${nombre}.png`
  if (completa) await page.screenshot({ path: destino, animations: 'disabled' })
  else await page.locator('main').screenshot({ path: destino, animations: 'disabled' })
}

/** Teclea un token como lo haría un lector USB. */
async function leerConLector(page: Page, token: string) {
  await page.getByRole('heading', { name: 'Escáner' }).click()
  await page.keyboard.type(token, { delay: 5 })
  await page.keyboard.press('Enter')
}

test.describe.configure({ mode: 'serial' })

test('personal: Inicio, Escáner, Registro manual, Movimientos, Cierre, Estudiantes, Ficha, Solicitudes', async ({
  page,
}) => {
  // Una solicitud de apoderado pendiente para la bandeja (y para la captura de Mi familia).
  const correo = await registrarFamilia(`Captura${MARCA}`, {
    estudiante: '90000004',
    fecha_nacimiento: '2012-05-01',
    grado: 1,
    seccion: 'B',
  })
  process.env.CAPTURA_CORREO_FAMILIA = correo

  await ingresar(page, 'auxiliar')

  // Escáner con un ingreso registrado (Ana, carnet conocido).
  await page.goto('/asistencia/escaner')
  await page.getByRole('button', { name: 'Ingreso' }).click()
  await leerConLector(page, ENTORNO.tokenQr)
  await expect(page.getByRole('article').first()).toContainText(/Aguilar/i)
  await capturar(page, 'escaner')

  // Inicio ya con un ingreso del día (pantalla completa, con menú y barra).
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Resumen' })).toBeVisible()
  await capturar(page, 'inicio', true)

  await page.goto('/asistencia/manual')
  await expect(page.getByRole('heading', { name: 'Registro manual' })).toBeVisible()
  await expect(page.getByText(/Benites|Cruz|Díaz|Espinoza/).first()).toBeVisible()
  await capturar(page, 'registro-manual')

  await page.goto('/asistencia/movimientos')
  await page.getByLabel('Estudiante', { exact: true }).fill('Aguilar')
  await page.getByRole('button', { name: /Aguilar Prueba/ }).click()
  await expect(page.getByRole('region', { name: 'Estado de hoy' })).toBeVisible()
  await capturar(page, 'movimientos')

  await page.goto('/asistencia/cierre')
  await expect(page.getByRole('region', { name: 'Vista previa del cierre' })).toBeVisible()
  await expect(page.getByRole('checkbox').first()).toBeVisible()
  await capturar(page, 'cierre-dia')

  await page.goto('/estudiantes')
  await expect(page.getByRole('region', { name: 'Lista de estudiantes' })).toContainText(/Aguilar/i)
  await capturar(page, 'estudiantes')

  await page.getByRole('link', { name: 'Aguilar Prueba, Ana', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Datos personales' })).toBeVisible()
  await capturar(page, 'ficha-estudiante')

  await page.goto('/apoderados/solicitudes')
  await expect(
    page
      .getByRole('main')
      .getByText(/Captura/i)
      .first(),
  ).toBeVisible()
  await capturar(page, 'solicitudes-apoderados')
})

test('administrador: vista previa de una nómina importada', async ({ page }) => {
  const pdf = process.env.E2E_NOMINA_PDF
  test.skip(!pdf, 'la pila no generó la nómina sintética')
  await ingresar(page, 'admin')
  await page.goto('/estudiantes/importar')
  await page.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º B' })
  await page.getByLabel('Archivo PDF').setInputFiles(pdf!)
  await page.getByRole('button', { name: 'Leer nómina' }).click()
  await expect(
    page.getByRole('region', { name: 'Vista previa de la nómina' }).getByText(/Válida: \d/),
  ).toBeVisible()
  await capturar(page, 'importar-nominas')
})

test('familia: Mi familia en la computadora y en el celular', async ({ page }) => {
  const correo = process.env.CAPTURA_CORREO_FAMILIA!
  await activarFamilia(page, correo)
  await expect(page.getByRole('region', { name: 'Avisos en este celular' })).toBeVisible()
  await capturar(page, 'mi-familia')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/familia')
  await expect(page.getByRole('heading', { name: 'Mi familia' })).toBeVisible()
  await page.screenshot({ path: `${CARPETA}mi-familia-celular.png`, fullPage: true })
})
