import { expect, ingresar, test } from './apoyo'

/**
 * Operación diaria, segunda parte (F13e-2: N-185, N-186). El cierre con casillas se prueba en
 * asistencia.spec.ts (cierra 1.º A); aquí, «Todas las aulas» marca solo las cerrables y
 * Movimientos tiene el buscador arriba y las pestañas.
 */
test.describe('Cierre con casillas y Movimientos reorganizado (F13e-2)', () => {
  test('«Todas las aulas» marca solo las que se pueden cerrar y cada grado tiene su casilla', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/cierre')
    const vista = page.getByRole('region', { name: 'Vista previa del cierre' })
    await expect(page.getByRole('group', { name: '1.º grado' })).toBeVisible()
    await expect(page.getByRole('group', { name: '2.º grado' })).toBeVisible()
    await expect(page.getByLabel('Alcance')).toHaveCount(0)
    await vista.getByRole('checkbox', { name: 'Todas las aulas' }).check()
    const marcadas = await vista
      .getByRole('checkbox', { name: /^\d\.º [A-Z]:/ })
      .evaluateAll(
        (cajas) =>
          cajas.filter((c) => (c as HTMLInputElement).checked && !(c as HTMLInputElement).disabled)
            .length,
      )
    const cerrables = await vista.getByText('Lista para cerrar').count()
    expect(marcadas).toBe(cerrables)
    await expect(
      page.getByRole('button', {
        name: `Cerrar ${cerrables} ${cerrables === 1 ? 'aula' : 'aulas'}`,
      }),
    ).toBeVisible()
  })

  test('Movimientos: el buscador arriba con foco y las pestañas «Fuera ahora» y «Permanencias»', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/movimientos')
    await expect(page.getByLabel('Estudiante', { exact: true })).toBeFocused()
    await expect(page.getByRole('tab', { name: /^Fuera ahora/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(page.getByRole('region', { name: 'Fuera ahora' })).toBeVisible()
    await page.getByRole('tab', { name: 'Permanencias' }).click()
    await expect(page.getByRole('region', { name: 'Permanencias autorizadas' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Fuera ahora' })).toHaveCount(0)
  })
})
