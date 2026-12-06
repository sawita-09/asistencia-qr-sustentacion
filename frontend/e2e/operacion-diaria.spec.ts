import { expect, ingresar, test } from './apoyo'

/**
 * Operación diaria, primera parte (F13e-1: N-183, N-184): la relación diaria se descarga en
 * Excel por hojas y el escáner muestra el horario del día. La cámara no se puede probar sin
 * un celular real; la cubren las pruebas de la interfaz.
 */
test.describe('Operación diaria: Excel y escáner (F13e-1)', () => {
  test('el auxiliar descarga la relación diaria en Excel con el nombre del día', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/relacion')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '1.º A', exact: true })
      .click()
    await expect(page.getByRole('row', { name: /Aguilar Prueba/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /CSV/ })).toHaveCount(0)
    const descarga = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Descargar Excel' }).click()
    const archivo = await descarga
    expect(archivo.suggestedFilename()).toMatch(/^relacion-diaria-\d{4}-\d{2}-\d{2}\.xlsx$/)
  })

  test('el escáner muestra arriba el horario general del día', async ({ page }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/escaner')
    const franja = page.getByRole('region', { name: 'Horario de hoy' })
    // Horario de la semilla: apertura 00:00, sin tolerancia, límite del QR 23:58, salida 23:58.
    await expect(franja).toContainText('Apertura 00:00')
    await expect(franja).toContainText('Puntual hasta 00:00')
    await expect(franja).toContainText('Límite del QR 23:58')
    await expect(franja).toContainText('Salida 23:58')
    await expect(page.getByLabel('Dispositivo')).toHaveCount(0)
  })
})
