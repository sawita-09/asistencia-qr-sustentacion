import { expect, ingresar, test } from './apoyo'

test.describe('Estudiantes (RF-EST-02, RF-EST-06, RF-IMP-01 a 11)', () => {
  test('alta individual con documento con cero inicial y rechazo del duplicado', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/estudiantes')
    await page.getByRole('button', { name: 'Registrar estudiante' }).click()
    const dialogo = page.getByRole('dialog')
    await dialogo.getByLabel('Apellidos').fill('Zapata Prueba')
    await dialogo.getByLabel('Nombres').fill('Nuevo')
    await dialogo.getByLabel('Número de documento').fill('01234560')
    await dialogo.getByLabel('Fecha de nacimiento').fill('2012-06-01')
    await dialogo.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º A' })
    await dialogo.getByRole('button', { name: 'Registrar' }).click()
    await expect(
      page.getByText(/Se registró a Nuevo Zapata Prueba con el N\.º de carnet EST-\d{6}\./),
    ).toBeVisible()
    await page.getByLabel('Buscar').fill('01234560')
    await expect(
      page.getByRole('link', { name: 'Zapata Prueba, Nuevo', exact: true }),
    ).toBeVisible()

    // El mismo documento para otra persona se rechaza y nunca se fusiona (RF-EST-05, E-06).
    await page.getByRole('button', { name: 'Registrar estudiante' }).click()
    await dialogo.getByLabel('Apellidos').fill('Otro Prueba')
    await dialogo.getByLabel('Nombres').fill('Homónimo')
    await dialogo.getByLabel('Número de documento').fill('01234560')
    await dialogo.getByLabel('Fecha de nacimiento').fill('2012-06-02')
    await dialogo.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º B' })
    await dialogo.getByRole('button', { name: 'Registrar' }).click()
    await expect(dialogo.getByText(/Ese documento ya pertenece al estudiante EST-/)).toBeVisible()
  })

  test('importación de una nómina sintética: vista previa, duplicada y confirmación', async ({
    page,
  }) => {
    const pdf = process.env.E2E_NOMINA_PDF
    test.skip(!pdf, 'la pila de punta a punta no generó la nómina sintética')
    await ingresar(page, 'admin')
    await page.goto('/estudiantes/importar')
    await page.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º B' })
    await page.getByLabel('Archivo PDF').setInputFiles(pdf!)
    await page.getByRole('button', { name: 'Leer nómina' }).click()
    const vista = page.getByRole('region', { name: 'Vista previa de la nómina' })
    await expect(vista.getByText('Válida: 2')).toBeVisible()
    await expect(vista.getByText('Duplicada: 1')).toBeVisible()
    await expect(vista.getByRole('row', { name: /DIAZ PRUEBA/ })).toContainText(
      'ya está en esta aula',
    )
    await vista.getByRole('button', { name: 'Marcar todas las válidas (2)' }).click()
    await vista.getByLabel(/Revisé las filas elegidas/).check()
    await vista.getByRole('button', { name: 'Importar 2 filas' }).click()
    await expect(
      page.getByText(
        /Importación aplicada en 1\.º B: 2 registrados, 0 incorporados y 1 fila sin importar\./,
      ),
    ).toBeVisible()

    // Repetir la misma nómina ya no tiene filas válidas.
    await page.getByRole('button', { name: 'Importar otra nómina' }).click()
    await page.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º B' })
    await page.getByLabel('Archivo PDF').setInputFiles(pdf!)
    await page.getByRole('button', { name: 'Leer nómina' }).click()
    await expect(vista.getByText('Duplicada: 3')).toBeVisible()
  })
})
