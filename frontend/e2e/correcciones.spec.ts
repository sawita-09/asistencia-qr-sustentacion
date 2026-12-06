import { expect, hoyLima, ingresar, test } from './apoyo'

test.describe('Justificaciones (RF-JUS-01, RF-JUS-02)', () => {
  test('una justificación convierte la F del cierre en J y anularla la revierte', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    // W15: Justificaciones abre la lista; se elige al estudiante por aula, sin buscar su nombre.
    await page.goto('/asistencia/justificaciones')
    await page.getByRole('button', { name: 'Registrar justificación' }).click()
    const eleccion = page.getByRole('dialog', { name: '¿A quién justificas?' })
    await eleccion.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º A' })
    await eleccion.getByRole('button', { name: /Cruz Prueba, Mía/ }).click()
    const dialogo = page.getByRole('dialog', { name: 'Registrar justificación' })
    await dialogo.getByLabel('Falta', { exact: true }).check()
    await dialogo.getByLabel('Desde').fill(hoyLima())
    await dialogo.getByLabel('Hasta').fill(hoyLima())
    await dialogo.getByLabel('Referencia').fill('Certificado médico 123')
    await dialogo.getByRole('button', { name: 'Registrar' }).click()
    await expect(
      page.getByText('Justificación registrada para Cruz Prueba, Mía: 1 día de clases.'),
    ).toBeVisible()
    await expect(page.getByRole('row', { name: /Cruz Prueba, Mía/ })).toBeVisible()

    await page.goto('/asistencia/relacion')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '1.º A', exact: true })
      .click()
    await expect(page.getByRole('row', { name: /Cruz Prueba/ })).toContainText('Falta justificada')

    // Anular, en la ficha: desde la fila de la lista.
    await page.goto('/asistencia/justificaciones')
    await page
      .getByRole('row', { name: /Cruz Prueba, Mía/ })
      .getByRole('link')
      .click()
    await page
      .getByRole('region', { name: 'Justificaciones' })
      .getByRole('button', { name: 'Anular' })
      .click()
    await page.getByRole('dialog').getByLabel('Motivo').fill('Registrada por error')
    await page.getByRole('dialog').getByRole('button', { name: 'Anular justificación' }).click()
    await expect(page.getByText('Justificación anulada.')).toBeVisible()
    await page.goto('/asistencia/relacion')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '1.º A', exact: true })
      .click()
    const fila = page.getByRole('row', { name: /Cruz Prueba/ })
    await expect(fila).toContainText('Falta')
    await expect(fila).not.toContainText('justificada')
  })
})
