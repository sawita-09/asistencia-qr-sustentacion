import type { Page } from '@playwright/test'

import { activarFamilia, expect, registrarFamilia, test } from './apoyo'

/**
 * Avisos al celular (F11e, RF-NOT-01, N-156 a N-163). Chromium sin interfaz no tiene un
 * servicio de avisos real: se simula solo PushManager (la suscripción del navegador). El
 * service worker, el permiso, la API y la base de datos son los reales. El envío real se
 * prueba en supabase/e2e/despacho_avisos.ts y con celulares.
 */

const MARCA = Date.now()

/** PushManager simulado: guarda la suscripción en localStorage para sobrevivir recargas. */
async function simularPushManager(page: Page) {
  await page.addInitScript(() => {
    const crear = (endpoint: string) => ({
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: 'B' + 'x'.repeat(86), auth: 'a'.repeat(22) } }),
      unsubscribe: async () => {
        localStorage.removeItem('e2e-push')
        return true
      },
    })
    PushManager.prototype.subscribe = async function () {
      const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${crypto.randomUUID()}`
      localStorage.setItem('e2e-push', endpoint)
      localStorage.setItem('e2e-push-ultimo', endpoint)
      return crear(endpoint) as unknown as PushSubscription
    }
    PushManager.prototype.getSubscription = async function () {
      const endpoint = localStorage.getItem('e2e-push')
      return (endpoint ? crear(endpoint) : null) as unknown as PushSubscription | null
    }
  })
}

/** Estado de un endpoint en el servidor, con la sesión de la página. */
async function estadoEnServidor(page: Page, endpoint: string) {
  return page.evaluate(async (e) => {
    const clave = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!
    const token = (JSON.parse(localStorage.getItem(clave)!) as { access_token: string })
      .access_token
    const respuesta = await fetch('/api/v1/familia/avisos/estado', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: e }),
    })
    return (await respuesta.json()) as { activa: boolean; dispositivos: number }
  }, endpoint)
}

test.describe('Avisos al celular (F11e)', () => {
  test('un apoderado activa y desactiva los avisos de su celular, y cerrar sesión los apaga', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['notifications'])
    await simularPushManager(page)
    // Con la solicitud pendiente ya es apoderado: puede activar los avisos (N-163).
    const correo = await registrarFamilia(`Avisos${MARCA}`, {
      estudiante: '90000004',
      fecha_nacimiento: '2012-05-01',
      grado: 1,
      seccion: 'B',
    })
    await activarFamilia(page, correo)

    const avisos = page.getByRole('region', { name: 'Avisos en este celular' })
    await expect(avisos).toContainText('Recibe un aviso cuando tu hija o hijo ingresa')
    await avisos.getByRole('button', { name: 'Activar avisos' }).click()
    await expect(avisos).toContainText('Este celular recibe avisos')
    await expect(avisos).toContainText('solo aparece el nombre de pila')
    // El service worker real quedó registrado y activo.
    expect(
      await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL),
    ).toMatch(/\/sw\.js$/)

    // Al volver a la página, el estado se lee del servidor con el endpoint del navegador.
    await page.reload()
    await expect(avisos).toContainText('Este celular recibe avisos')

    await avisos.getByRole('button', { name: 'Desactivar' }).click()
    await expect(avisos.getByRole('button', { name: 'Activar avisos' })).toBeVisible()

    // Cerrar sesión desactiva los avisos de este celular (N-159).
    await avisos.getByRole('button', { name: 'Activar avisos' }).click()
    await expect(avisos).toContainText('Este celular recibe avisos')
    const endpoint = await page.evaluate(() => localStorage.getItem('e2e-push-ultimo'))
    expect((await estadoEnServidor(page, endpoint!)).activa).toBe(true)
    await page.getByRole('button', { name: 'Cerrar sesión' }).click()
    await expect(page.getByLabel('Correo electrónico')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('e2e-push'))).toBeNull()

    await page.getByLabel('Correo electrónico').fill(correo)
    await page.getByLabel('Contraseña', { exact: true }).fill('FamiliaE2E2026')
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await expect(page.getByRole('heading', { name: 'Mi familia' })).toBeVisible()
    expect(await estadoEnServidor(page, endpoint!)).toEqual({ activa: false, dispositivos: 0 })
    await expect(avisos.getByRole('button', { name: 'Activar avisos' })).toBeVisible()
  })

  test('el manifiesto permite instalar el sitio (requisito de iPhone, N-162)', async ({ page }) => {
    await page.goto('/ingresar')
    const enlace = await page.locator('link[rel="manifest"]').getAttribute('href')
    const manifiesto = (await (await page.request.get(enlace!)).json()) as {
      display: string
      icons: { sizes: string }[]
    }
    expect(manifiesto.display).toBe('standalone')
    expect(manifiesto.icons.map((i) => i.sizes)).toEqual(['192x192', '512x512'])
    const sw = await page.request.get('/sw.js')
    expect(sw.ok()).toBeTruthy()
    expect(await sw.text()).toContain("addEventListener('notificationclick'")
  })
})
