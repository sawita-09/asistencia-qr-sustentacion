import { activarFamilia, expect, ingresar, registrarFamilia, test } from './apoyo'

/**
 * Solicitudes de apoderados: aviso en la campana al llegar, cajas y filtro por aula (F13d:
 * N-181, N-182). Estudiante de la semilla: Espinoza (90000005, 1.º B).
 */
test('una solicitud nueva avisa en la campana, abre desde ahí y la bandeja filtra por aula', async ({
  browser,
}) => {
  const apellidos = `Aviso${Date.now()}`
  const correo = await registrarFamilia(apellidos, {
    estudiante: '90000005',
    fecha_nacimiento: '2012-05-01',
    grado: 1,
    seccion: 'B',
  })
  const familia = await browser.newPage()
  await activarFamilia(familia, correo)
  await familia.close()

  const page = await browser.newPage()
  await ingresar(page, 'auxiliar')
  await page.getByRole('button', { name: /^Avisos/ }).click()
  const panel = page.getByRole('region', { name: 'Avisos' })
  const aviso = panel.getByRole('link', {
    name: 'Nueva solicitud de apoderado: Espinoza Prueba, Rosa (1.º B)',
  })
  await expect(aviso.first()).toBeVisible()
  await aviso.first().click()
  await expect(page.getByRole('heading', { name: new RegExp(apellidos) })).toBeVisible()

  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: /Solicitudes de apoderados/ })
    .click()
  const cajas = page.getByRole('group', { name: 'Solicitudes por estado' })
  await expect(cajas.getByRole('button', { name: /Pendientes/ })).toContainText(/[1-9]/)
  const lista = page.getByRole('list', { name: 'Solicitudes' })
  await page.getByLabel('Aula').selectOption({ label: '1.º A' })
  await expect(lista.getByRole('listitem').filter({ hasText: apellidos })).toHaveCount(0)
  await page.getByLabel('Aula').selectOption({ label: '1.º B' })
  await expect(lista.getByRole('listitem').filter({ hasText: apellidos })).toHaveCount(1)
  await page.close()
})
