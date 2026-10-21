import { expect, test } from '@playwright/test'

import { hoyLima, ingresar } from './apoyo'

test.describe('Estudiantes sin aula (RF-EST-10) y preparación del año (RF-EST-09)', () => {
  test('el auxiliar ve a quien no tiene aula y lo incorpora; deja de figurar en la lista', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/estudiantes')
    await page.getByRole('link', { name: 'Sin aula' }).click()
    await expect(page.getByRole('heading', { name: 'Estudiantes sin aula' })).toBeVisible()

    const tabla = page.getByRole('table')
    const fila = tabla.getByRole('row', { name: /Huamán Prueba, Teo/ })
    await expect(fila).toContainText('Aún no asignado')
    await expect(fila).toContainText('Sin aula anterior registrada')
    await expect(fila).toContainText('90000009')

    await fila.getByRole('button', { name: 'Incorporar a Huamán Prueba, Teo' }).click()
    const dialogo = page.getByRole('dialog')
    await dialogo.getByLabel('Aula').selectOption({ label: '2.º A' })
    await dialogo.getByLabel('Fecha efectiva').fill(hoyLima())
    await dialogo.getByRole('button', { name: 'Incorporar' }).click()

    await expect(page.getByText('Se incorporó a Teo Huamán Prueba.')).toBeVisible()
    await expect(tabla.getByRole('row', { name: /Huamán Prueba, Teo/ })).toHaveCount(0)
  })
})
