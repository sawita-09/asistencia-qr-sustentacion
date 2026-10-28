import { activarFamilia, expect, ingresar, registrarFamilia, test } from './apoyo'

const MARCA = Date.now().toString(36)

test.describe('Ayuda en la aplicación (F15a, RF-AYU-01, RF-AYU-02)', () => {
  test('el auxiliar abre el «?» del escáner y el capítulo desde la página de ayuda', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/escaner')
    await page.getByRole('button', { name: 'Ayuda de esta pantalla' }).click()
    const dialogo = page.getByRole('dialog')
    await expect(dialogo.getByRole('heading', { name: 'Escáner QR' })).toBeVisible()
    await expect(dialogo).toContainText('Cambiar cámara')

    await dialogo.getByRole('link', { name: 'Ver en la página de ayuda' }).click()
    await expect(page).toHaveURL(/\/ayuda\/escaner$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Escáner QR' })).toBeVisible()
    await page.getByRole('link', { name: 'Volver al índice de la ayuda' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Ayuda' })).toBeVisible()
  })

  test('el docente llega a Ayuda desde el menú y no ve capítulos ajenos', async ({ page }) => {
    await ingresar(page, 'docente')
    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Ayuda' })
      .click()
    await expect(page).toHaveURL(/\/ayuda$/)
    // Dentro del contenido: el menú tiene sus propios enlaces con el mismo nombre.
    const contenido = page.getByRole('main')
    await expect(contenido.getByRole('heading', { level: 1, name: 'Ayuda' })).toBeVisible()
    await expect(contenido.getByRole('link', { name: 'Relación diaria' })).toBeVisible()
    await expect(contenido.getByRole('link', { name: 'Escáner QR' })).toHaveCount(0)
    await expect(contenido.getByRole('link', { name: 'Personal' })).toHaveCount(0)
    await expect(contenido.getByRole('heading', { name: 'Configuración' })).toHaveCount(0)
  })

  test('sin sesión se ve la guía de familias; la ayuda del personal pide ingresar', async ({
    page,
  }) => {
    await page.goto('/ingresar')
    await page.getByRole('link', { name: '¿Cómo funciona para las familias?' }).click()
    await expect(page).toHaveURL(/\/ayuda\/familias$/)
    await expect(page.getByRole('link', { name: 'Crear la cuenta de familia' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Escáner QR' })).toHaveCount(0)
    await page.getByRole('link', { name: 'Crear la cuenta de familia' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Crear la cuenta de familia' }),
    ).toBeVisible()
    await expect(page.getByText('Agregar estudiante', { exact: false }).first()).toBeVisible()

    await page.goto('/ayuda/escaner')
    await expect(page).toHaveURL(/\/ingresar$/)
  })

  test('la familia tiene su «?» y su propia página de ayuda', async ({ page }) => {
    const correo = await registrarFamilia(`Ayuda${MARCA}`, {
      estudiante: '90000004',
      fecha_nacimiento: '2012-05-01',
      grado: 1,
      seccion: 'B',
    })
    await activarFamilia(page, correo)

    await page.getByRole('button', { name: 'Ayuda de esta pantalla' }).click()
    const dialogo = page.getByRole('dialog')
    await expect(dialogo.getByRole('heading', { name: 'Mi familia' })).toBeVisible()
    await dialogo.getByRole('link', { name: 'Ver en la página de ayuda' }).click()
    await expect(page).toHaveURL(/\/familia\/ayuda\/mi-familia$/)
    await page.getByRole('link', { name: 'Volver al índice de la ayuda' }).click()
    const indice = page.getByRole('main')
    await expect(indice.getByRole('link', { name: 'Avisos en el celular' })).toBeVisible()
    await expect(indice.getByRole('link', { name: 'Inicio' })).toHaveCount(0)
    // La cuenta de familia no entra a la ayuda del personal (ADR-14).
    await page.goto('/ayuda')
    await expect(page).toHaveURL(/\/familia$/)
  })

  test('cada rol del personal ve en Ayuda solo lo que su menú permite', async ({ page }) => {
    await ingresar(page, 'admin')
    await page.goto('/ayuda')
    for (const grupo of [
      'Primeros pasos',
      'Asistencia',
      'Reportes',
      'Comunidad educativa',
      'Configuración',
    ]) {
      await expect(page.getByRole('heading', { name: grupo })).toBeVisible()
    }
    // En el contenido (el menú también tiene «Personal»).
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Personal', exact: true }),
    ).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Familia' })).toHaveCount(0)
  })
})
