import { expect, test } from '@playwright/test'

import { hoyLima, ingresar } from './apoyo'

test.describe('Justificaciones (RF-JUS-01, RF-JUS-02)', () => {
  test('una justificación convierte la F del cierre en J y anularla la revierte', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/justificaciones')
    await page.getByLabel('Estudiante').fill('Cruz Prueba')
    await page.getByRole('button', { name: /Cruz Prueba, Mía/ }).click()
    await page.getByRole('button', { name: 'Registrar justificación' }).click()
    const dialogo = page.getByRole('dialog')
    await dialogo.getByLabel('Falta', { exact: true }).check()
    await dialogo.getByLabel('Desde').fill(hoyLima())
    await dialogo.getByLabel('Hasta').fill(hoyLima())
    await dialogo.getByLabel('Referencia').fill('Certificado médico 123')
    await dialogo.getByRole('button', { name: 'Registrar' }).click()
    await expect(page.getByText('Justificación registrada para 1 día(s) de clases.')).toBeVisible()

    await page.goto('/asistencia/relacion')
    await page.getByLabel('Aula o grado').selectOption({ label: 'Aula 1.º A' })
    await expect(page.getByRole('row', { name: /Cruz Prueba/ })).toContainText('Falta justificada')

    await page.goto('/asistencia/justificaciones')
    await page.getByLabel('Estudiante').fill('Cruz Prueba')
    await page.getByRole('button', { name: /Cruz Prueba, Mía/ }).click()
    await page.getByRole('button', { name: 'Anular' }).click()
    await page.getByRole('dialog').getByLabel('Motivo').fill('Registrada por error')
    await page.getByRole('dialog').getByRole('button', { name: 'Anular justificación' }).click()
    await expect(page.getByText('Justificación anulada.')).toBeVisible()
    await page.goto('/asistencia/relacion')
    await page.getByLabel('Aula o grado').selectOption({ label: 'Aula 1.º A' })
    const fila = page.getByRole('row', { name: /Cruz Prueba/ })
    await expect(fila).toContainText('Falta')
    await expect(fila).not.toContainText('justificada')
  })
})
