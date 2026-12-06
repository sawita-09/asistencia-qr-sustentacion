import { expect, ingresar, test } from './apoyo'

test.describe('Carnets QR (RF-QR-02 a RF-QR-04)', () => {
  test('emitir devuelve el PDF al navegador; emitir de nuevo exige reponer', async ({ page }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/carnets')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '1.º B', exact: true })
      .click()
    const casilla = page.getByRole('checkbox', { name: 'Seleccionar a Pedro Díaz Prueba' })
    await casilla.check()
    const descarga = page.waitForEvent('download')
    await page.getByRole('button', { name: /^Emitir carnets \(1\)/ }).click()
    const archivo = await descarga
    expect(archivo.suggestedFilename()).toMatch(/^carnets-\d{8}-[0-9a-f]{8}\.pdf$/)
    const ruta = await archivo.path()
    expect(ruta).toBeTruthy()
    await expect(page.getByText(/1 carnet\. El PDF se descargó a tu computadora/)).toBeVisible()
    // Con carnet activo, la fila ya no se puede «emitir»: solo reponer (con motivo).
    await casilla.check()
    await expect(page.getByRole('button', { name: /^Emitir carnets \(0\)/ })).toBeDisabled()
    await expect(page.getByRole('button', { name: /^Reponer \(1\)/ })).toBeEnabled()
  })
})
