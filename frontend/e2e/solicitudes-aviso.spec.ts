import { activarFamilia, expect, ingresar, registrarFamilia, test } from './apoyo'

/**
 * Solicitudes de apoderados: aviso en la campana al llegar, cajas y filtro por aula (F13d:
 * N-181, N-182). Al abrir la campana el aviso queda leído, sin botón por aviso (N-222), y la
 * lista de Estudiantes dice quién tiene una solicitud pendiente (N-218). Estudiante de la
 * semilla: Espinoza (90000005, 1.º B).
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
  // Exacto: Inicio tiene además la zona «Últimos avisos».
  const panel = page.getByRole('region', { name: 'Avisos', exact: true })
  const aviso = panel.getByRole('link', {
    name: 'Nueva solicitud de apoderado: Espinoza Prueba, Rosa (1.º B)',
  })
  await expect(aviso.first()).toBeVisible()
  // N-222: abrir la campana lo marca como leído; en esta vista sigue distinguido como nuevo.
  await expect(panel.getByText('Nuevo', { exact: true }).first()).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Marcar como leído' })).toHaveCount(0)
  // Inicio, que está detrás, deja de mostrarlo como nuevo sin esperar a su refresco.
  await expect(
    page.getByRole('region', { name: 'Últimos avisos' }).getByText('Nuevo', { exact: true }),
  ).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Avisos/ }).click()
  await expect(aviso.first()).toBeVisible()
  await expect(panel.getByText('Nuevo', { exact: true })).toHaveCount(0)
  await aviso.first().click()
  await expect(page.getByRole('heading', { name: new RegExp(apellidos) })).toBeVisible()

  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: /Solicitudes de apoderados/ })
    .click()
  const cajas = page.getByRole('group', { name: 'Solicitudes por estado' })
  await expect(cajas.getByRole('button', { name: /Pendientes/ })).toContainText(/[1-9]/)
  const lista = page.getByRole('list', { name: 'Solicitudes' })
  await page
    .getByRole('group', { name: 'Aula', exact: true })
    .getByRole('button', { name: '1.º A', exact: true })
    .click()
  await expect(lista.getByRole('listitem').filter({ hasText: apellidos })).toHaveCount(0)
  await page
    .getByRole('group', { name: 'Aula', exact: true })
    .getByRole('button', { name: '1.º B', exact: true })
    .click()
  await expect(lista.getByRole('listitem').filter({ hasText: apellidos })).toHaveCount(1)

  // N-218: en Estudiantes, el aula dice cuántos tienen una solicitud pendiente y los filtra.
  await page.goto('/estudiantes')
  await page
    .getByRole('group', { name: 'Aula', exact: true })
    .getByRole('button', { name: '1.º B', exact: true })
    .click()
  const porApoderado = page.getByRole('group', { name: 'Apoderado' })
  await expect(porApoderado.getByRole('button', { name: /^Con apoderado \d+$/ })).toBeVisible()
  await porApoderado.getByRole('button', { name: /^Con solicitud pendiente [1-9]\d*$/ }).click()
  const fila = page.getByRole('table').getByRole('row', { name: /Espinoza/ })
  await expect(fila).toContainText('Sin apoderado')
  await expect(fila).toContainText(/solicitud(es)? pendiente/)
  await porApoderado.getByRole('button', { name: /^Sin apoderado [1-9]\d*$/ }).click()
  await expect(page.getByRole('table').getByRole('row', { name: /Espinoza/ })).toBeVisible()
  await page.close()
})
