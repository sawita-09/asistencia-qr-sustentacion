import { expect, ingresar, mesAnterior, primerDiaLectivo, test } from './apoyo'

const NOMBRE_MES = new Intl.DateTimeFormat('es-PE', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
function nombreMes(mes: string): string {
  const texto = NOMBRE_MES.format(new Date(`${mes.slice(0, 7)}-01T12:00:00Z`))
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

test.describe('Cierre mensual y reporte (RF-MES-01 a 05, RF-REP-01 a 03)', () => {
  const mes = mesAnterior()

  test('el auxiliar cierra el mes terminado; el reporte pasa a definitivo y el Excel se descarga', async ({
    page,
  }) => {
    test.skip(!mes, 'el mes anterior no pertenece al año escolar de prueba')
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/cierre-mensual')
    await page.getByLabel('Mes').selectOption({ label: nombreMes(mes!) })
    await page.getByLabel('Alcance').selectOption({ label: 'Un grado' })
    const vista = page.getByRole('region', { name: 'Vista previa del cierre mensual' })
    await expect(vista.getByRole('listitem').filter({ hasText: '1.º A' })).toContainText(
      'Lista para cerrar',
    )
    await expect(vista.getByRole('button', { name: 'Reabrir' })).toHaveCount(0)
    await page.getByRole('button', { name: /^Cerrar \d+ aula/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar el mes' }).click()
    await expect(page.getByText(/\d+ aulas? cerradas?\./)).toBeVisible()
    await expect(vista.getByRole('listitem').filter({ hasText: '1.º A' })).toContainText(
      /Cerrada.*versión 1/,
    )

    await page.goto('/reportes/mensual')
    await page.getByLabel('Mes').selectOption({ label: nombreMes(mes!) })
    await page.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º A' })
    await expect(page.getByText('Definitivo · versión 1')).toBeVisible()
    const tabla = page.getByRole('table', { name: 'Asistencia de 1.º A' })
    await expect(tabla.getByRole('row', { name: /AGUILAR PRUEBA/ })).toContainText('T')
    const descarga = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Descargar Excel' }).click()
    const archivo = await descarga
    expect(archivo.suggestedFilename()).toMatch(/^informe-asistencia-\d{4}-\d{2}-1A-v1\.xlsx$/)

    // El mes cerrado ya no admite contingencia (E-22): el servidor rechaza el ingreso y
    // la fila conserva su falta.
    await page.goto('/asistencia/manual')
    await page.getByLabel('Fecha').fill(primerDiaLectivo(mes!))
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '1.º A', exact: true })
      .click()
    await page.getByRole('button', { name: 'Puntual: Cruz Prueba, Mía' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'ya está cerrado' })).toBeVisible()
    await expect(page.getByText(/Cruz Prueba, Mía.*Falta/)).toBeVisible()
  })

  test('solo el administrador reabre, con motivo; el reporte vuelve a ser preliminar', async ({
    page,
  }) => {
    test.skip(!mes, 'el mes anterior no pertenece al año escolar de prueba')
    await ingresar(page, 'admin')
    await page.goto('/asistencia/cierre-mensual')
    await page.getByLabel('Mes').selectOption({ label: nombreMes(mes!) })
    await page.getByLabel('Alcance').selectOption({ label: 'Un aula' })
    await page.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º A' })
    // Espera a que la vista previa muestre solo el aula elegida (antes, el alcance anterior).
    const vista = page.getByRole('region', { name: 'Vista previa del cierre mensual' })
    await expect(vista.getByRole('listitem')).toHaveCount(1)
    await vista
      .getByRole('listitem')
      .filter({ hasText: '1.º A' })
      .getByRole('button', { name: 'Reabrir' })
      .click()
    const dialogo = page.getByRole('dialog')
    await dialogo.getByRole('button', { name: 'Reabrir el mes' }).click()
    await expect(dialogo.getByText(/Indica el motivo/)).toBeVisible()
    await dialogo.getByLabel('Motivo').fill('Carga de contingencia tardía')
    await dialogo.getByRole('button', { name: 'Reabrir el mes' }).click()
    await expect(page.getByText(`1.º A: ${nombreMes(mes!)} reabierto.`)).toBeVisible()
    await expect(page.getByText(/versión 1 · sustituida/)).toBeVisible()

    await page.goto('/reportes/mensual')
    await page.getByLabel('Mes').selectOption({ label: nombreMes(mes!) })
    await page.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º A' })
    await expect(page.getByText('PRELIMINAR', { exact: true })).toBeVisible()
    const descarga = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Descargar Excel (preliminar)' }).click()
    expect((await descarga).suggestedFilename()).toContain('PRELIMINAR')
  })
})
