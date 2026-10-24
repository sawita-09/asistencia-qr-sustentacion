import { apiComo, expect, ingresar, nuevoOperationId, ruta, test } from './apoyo'

/**
 * Ficha del personal y varias aulas por asignación (F13b: N-175, N-177). Se invita a un docente
 * nuevo para no cambiar las aulas del docente de la semilla, que usan otras pruebas.
 */
test.describe('Ficha del personal (F13b)', () => {
  test('el administrador abre la ficha de un docente y le asigna dos aulas a la vez', async ({
    page,
  }) => {
    const apellidos = `Ficha E2E ${Date.now()}`
    await ingresar(page, 'admin')
    await page.goto('/personal')
    await page.getByRole('button', { name: 'Invitar personal' }).click()
    const invitar = page.getByRole('dialog')
    await invitar.getByLabel('Correo electrónico').fill(`ficha.${Date.now()}@e2e.local`)
    await invitar.getByLabel('Nombres').fill('Rosa')
    await invitar.getByLabel('Apellidos').fill(apellidos)
    await invitar.getByLabel('Docente').check()
    await invitar.getByRole('button', { name: 'Enviar invitación' }).click()

    // El nombre en la lista abre la ficha.
    const lista = page.getByRole('region', { name: 'Lista del personal' })
    await lista
      .getByRole('link', { name: `${apellidos}, Rosa` })
      .first()
      .click()
    await expect(page.getByRole('heading', { name: `Rosa ${apellidos}` })).toBeVisible()
    await expect(page.getByRole('tab')).toHaveText([
      'Datos y roles',
      'Aulas',
      'Actividad',
      'Cambios que hizo',
      'Cambios en su cuenta',
    ])

    await page.getByRole('tab', { name: 'Aulas' }).click()
    await expect(page.getByText('Sin asignaciones en este año.')).toBeVisible()
    await page.getByRole('button', { name: 'Nueva asignación' }).click()
    const dialogo = page.getByRole('dialog', {
      name: new RegExp(`Nueva asignación de Rosa ${apellidos}`),
    })
    await dialogo
      .getByRole('group', { name: '1.º grado' })
      .getByRole('checkbox', { name: '1.º B' })
      .check()
    await dialogo
      .getByRole('group', { name: '2.º grado' })
      .getByRole('checkbox', { name: '2.º A' })
      .check()
    await dialogo.getByRole('button', { name: 'Asignar' }).click()
    await expect(page.getByText(`Rosa ${apellidos} asignado/a a 1.º B y 2.º A.`)).toBeVisible()
    const tabla = page.getByRole('table', { name: `Asignaciones de Rosa ${apellidos}` })
    await expect(tabla.getByRole('row')).toHaveCount(3)

    // Al volver a abrir el diálogo, esas aulas ya no se pueden elegir como curso.
    await page.getByRole('button', { name: 'Nueva asignación' }).click()
    await expect(dialogo.getByRole('checkbox', { name: '1.º B (ya asignada)' })).toBeDisabled()
    await dialogo.getByRole('button', { name: 'Cancelar' }).click()

    // En «Cambios en su cuenta» queda la invitación, en palabras.
    await page.getByRole('tab', { name: 'Cambios en su cuenta' }).click()
    await expect(
      page.getByRole('listitem', { name: new RegExp(`invitó a Rosa ${apellidos}`) }),
    ).toBeVisible()
  })

  test('el auxiliar abre «Mi ficha», corrige su apellido y ve lo que hizo; no abre fichas ajenas', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.getByRole('link', { name: 'Mi ficha' }).click()
    await expect(page.getByRole('heading', { name: 'Auxiliar Prueba E2E' })).toBeVisible()
    await expect(page.getByRole('tab')).toHaveText([
      'Datos y roles',
      'Actividad',
      'Cambios que hizo',
    ])
    await expect(page.getByRole('button', { name: 'Roles' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Corregir nombres' }).click()
    const dialogo = page.getByRole('dialog')
    await dialogo.getByLabel('Apellidos').fill('Prueba E2E Corregido')
    await dialogo.getByLabel(/Motivo/).fill('Faltaba mi segundo apellido')
    await dialogo.getByRole('button', { name: /Guardar/ }).click()
    await expect(page.getByRole('heading', { name: 'Auxiliar Prueba E2E Corregido' })).toBeVisible()

    await page.getByRole('tab', { name: 'Cambios que hizo' }).click()
    await expect(
      page
        .getByRole('listitem', { name: /corrigió los nombres de Auxiliar Prueba E2E Corregido/ })
        .first(),
    ).toBeVisible()

    // La ficha de otra persona: el servidor la niega.
    const admin = await apiComo('admin')
    const idAdmin = ((await (await admin.get(ruta('/sesion/yo'))).json()) as { id: string }).id
    await page.goto(`/personal/${idAdmin}`)
    await expect(page.getByText('Solo puedes ver tu propia ficha.')).toBeVisible()

    // Se deja el nombre como estaba (otras pruebas lo usan).
    const auxiliar = await apiComo('auxiliar')
    const idAux = ((await (await auxiliar.get(ruta('/sesion/yo'))).json()) as { id: string }).id
    const restaurar = await auxiliar.patch(ruta(`/personal/${idAux}`), {
      data: {
        operation_id: nuevoOperationId(),
        nombres: 'Auxiliar',
        apellidos: 'Prueba E2E',
        motivo: 'Fin de la prueba',
      },
    })
    expect(restaurar.ok()).toBeTruthy()
    await admin.dispose()
    await auxiliar.dispose()
  })

  test('el docente no tiene ficha', async ({ page }) => {
    await ingresar(page, 'docente')
    await expect(page.getByRole('link', { name: 'Mi ficha' })).toHaveCount(0)
  })
})
