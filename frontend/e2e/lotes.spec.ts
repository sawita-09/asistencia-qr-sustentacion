import { expect, test } from '@playwright/test'

import { apiComo, ingresar, ruta } from './apoyo'

// Corre después de `estudiantes` (importa la nómina sintética en 1.º B) y antes de `mensual`.
test.describe('Compensar un lote de importación (RF-IMP-09, N-38, N-39)', () => {
  test('solo el administrador compensa: anula las asignaciones y conserva a los estudiantes', async ({
    page,
  }) => {
    test.skip(!process.env.E2E_NOMINA_PDF, 'sin nómina sintética no hay lote que compensar')
    const auxiliar = await apiComo('auxiliar')
    expect((await auxiliar.get(ruta('/importaciones/lotes'))).status()).toBe(403)
    await auxiliar.dispose()

    await ingresar(page, 'admin')
    await page.goto('/estudiantes/importar')
    await page.getByRole('link', { name: 'Lotes importados' }).click()
    const lotes = page.getByRole('region', { name: 'Lotes importados' })
    await lotes
      .getByRole('button', { name: /Revisar el lote de 1\.º B/ })
      .first()
      .click()

    const revision = page.getByRole('region', { name: 'Revisión del lote' })
    await expect(revision.getByRole('row', { name: /FLORES PRUEBA, Carla/ })).toBeVisible()
    await expect(revision.getByRole('row', { name: /GOMEZ PRUEBA, Hugo/ })).toBeVisible()
    await revision.getByRole('button', { name: 'Compensar lote' }).click()
    const dialogo = page.getByRole('dialog')
    await dialogo.getByLabel('Motivo').fill('Prueba: nómina importada en el aula equivocada')
    await dialogo.getByRole('button', { name: 'Compensar lote' }).click()

    await expect(revision.getByText(/Lote compensado: 2 asignación/)).toBeVisible()
    await expect(lotes.getByText('Compensado')).toBeVisible()

    // La estudiante conserva su ID y su ficha muestra la asignación anulada.
    await revision.getByRole('link', { name: 'FLORES PRUEBA, Carla' }).click()
    await expect(page.getByRole('heading', { name: 'Asignaciones anuladas' })).toBeVisible()
    await expect(page.getByText(/nómina importada en el aula equivocada/)).toBeVisible()
  })
})
