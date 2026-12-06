import type { Page } from '@playwright/test'

import { ENTORNO, expect, ingresar, test } from './apoyo'

/**
 * Escáner sin conexión (RF-OFF-01, N-194 a N-197, ADR-15): con la red cortada las lecturas se
 * guardan en el equipo como «Pendiente de enviar» y nunca se muestran como registradas; al
 * volver la red se envían solas, con la misma clave y la hora del dispositivo, y quedan
 * marcadas «sin conexión». Usa los carnets de Sofía y Tomás (2.º A), propios de esta prueba.
 */
async function leerConLector(page: Page, token: string) {
  await page.getByRole('heading', { name: 'Escáner' }).click()
  await page.keyboard.type(token, { delay: 5 })
  await page.keyboard.press('Enter')
}

test.describe('Escáner sin conexión (F12b-1)', () => {
  test('sin red encola; al volver la envía con la hora del equipo y la relación la marca', async ({
    page,
    context,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/escaner')
    await page.getByRole('button', { name: 'Ingreso' }).click()
    const enviados: { operation_id: string; hora_dispositivo?: string }[] = []
    await page.route('**/api/v1/asistencia/ingresos/qr', async (route) => {
      enviados.push(route.request().postDataJSON() as { operation_id: string })
      await route.continue()
    })

    await context.setOffline(true)
    await leerConLector(page, ENTORNO.tokenQr3)
    const tarjeta = page.getByRole('article').first()
    await expect(tarjeta).toContainText('Pendiente de enviar')
    await expect(tarjeta).not.toContainText('Registrado')
    await expect(tarjeta).not.toContainText(ENTORNO.tokenQr3)
    const estado = page.getByRole('region', { name: 'Lecturas sin conexión' })
    await expect(estado).toContainText('Sin conexión')
    await expect(estado).toContainText('1 lectura pendiente de enviar')
    expect(enviados).toHaveLength(0)

    // Otra lectura, y una tercera que ya venía en la cola con una hora del equipo adelantada
    // diez minutos (reloj mal puesto): el servidor la rechaza.
    await page.waitForTimeout(400)
    const clave = await page.evaluate(() =>
      Object.keys(localStorage).find((k) => k.startsWith('escaner.cola.')),
    )
    expect(clave).toBeTruthy()
    await page.evaluate(
      ([k, token]) => {
        const cola = JSON.parse(localStorage.getItem(k!)!) as Record<string, string>[]
        const futura = new Date(Date.now() + 10 * 60_000)
        cola.push({
          id: crypto.randomUUID(),
          token: token!,
          modo: 'INGRESO',
          hora: futura.toISOString(),
          fecha: cola[0]!.fecha!,
        })
        localStorage.setItem(k!, JSON.stringify(cola))
      },
      [clave, ENTORNO.tokenQr4],
    )

    // Vuelve la red: la cola se envía sola y en orden.
    await context.setOffline(false)
    await expect(
      page.getByRole('article').filter({ hasText: 'Sinred Prueba, Sofía' }),
    ).toContainText('Registrado sin conexión')
    await expect(page.getByRole('article').filter({ hasText: 'no es creíble' })).toBeVisible()
    await expect(estado).toHaveCount(0)
    expect(enviados).toHaveLength(2)
    expect(enviados.every((e) => typeof e.hora_dispositivo === 'string')).toBe(true)
    expect(await page.evaluate((k) => localStorage.getItem(k!), clave)).toBeNull()

    // La relación diaria de 2.º A marca el ingreso como leído sin conexión.
    await page.goto('/asistencia/relacion')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '2.º A', exact: true })
      .click()
    await expect(page.getByRole('row', { name: /Sinred Prueba, Sofía/ })).toContainText(
      'QR, sin conexión',
    )
  })
})
