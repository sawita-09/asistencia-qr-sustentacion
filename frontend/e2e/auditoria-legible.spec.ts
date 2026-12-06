import { apiComo, expect, hoyLima, ingresar, ruta, test } from './apoyo'

/**
 * Auditoría legible (F13b: N-176): frases en lugar de códigos, «sobre qué», filtros por tema y
 * persona, datos técnicos plegados; el auxiliar ve solo lo suyo.
 */
test.describe('Auditoría legible (F13b)', () => {
  test('el administrador ve quién invitó a quién, filtra por tema y persona y abre los datos técnicos', async ({
    page,
  }) => {
    const apellidos = `Legible E2E ${Date.now()}`
    await ingresar(page, 'admin')
    await page.goto('/personal')
    await page.getByRole('button', { name: 'Invitar personal' }).click()
    const dialogo = page.getByRole('dialog')
    await dialogo.getByLabel('Correo electrónico').fill(`legible.${Date.now()}@e2e.local`)
    await dialogo.getByLabel('Nombres').fill('Ana')
    await dialogo.getByLabel('Apellidos').fill(apellidos)
    await dialogo.getByLabel('Docente').check()
    await dialogo.getByRole('button', { name: 'Enviar invitación' }).click()
    await expect(page.getByRole('region', { name: 'Lista del personal' })).toContainText(apellidos)

    await page.goto('/reportes/auditoria')
    await page.getByLabel('Tema').selectOption({ label: 'Personal y sesiones' })
    const persona = page.getByLabel('Persona', { exact: true })
    const opcionAdmin = persona.getByRole('option', { name: /Directora/ })
    await persona.selectOption({ label: (await opcionAdmin.textContent()) ?? '' })

    const registro = page.getByRole('listitem', { name: new RegExp(`invitó a Ana ${apellidos}`) })
    await expect(registro).toBeVisible()
    await expect(registro.locator('strong')).toContainText('Directora')
    await expect(registro).toContainText('Personal y sesiones')
    // El código de la acción solo aparece al abrir «Datos técnicos».
    await expect(registro.getByText('personal.registrar')).toBeHidden()
    await registro.getByText('Datos técnicos').click()
    await expect(registro.getByText('personal.registrar')).toBeVisible()

    // Los procesos automáticos no invitan a nadie.
    await persona.selectOption({ label: 'Procesos automáticos' })
    await expect(page.getByRole('listitem', { name: /invitó a/ })).toHaveCount(0)
  })

  test('el auxiliar ve solo su propia actividad y no puede pedir la de otra persona', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/reportes/auditoria')
    await expect(page.getByText(/Ves solo lo que tú registraste/)).toBeVisible()
    await expect(page.getByLabel('Persona', { exact: true })).toHaveCount(0)
    await expect(
      page.getByRole('listitem', { name: /^Auxiliar .* inició sesión/ }).first(),
    ).toBeVisible()

    // Por la API tampoco: la base rechaza (403), no responde vacío.
    const admin = await apiComo('admin')
    const idAdmin = ((await (await admin.get(ruta('/sesion/yo'))).json()) as { id: string }).id
    const auxiliar = await apiComo('auxiliar')
    const hoy = hoyLima()
    const ajena = await auxiliar.get(
      ruta(`/reportes/auditoria?desde=${hoy}&hasta=${hoy}&actor_id=${idAdmin}`),
    )
    expect(ajena.status()).toBe(403)
    const sistema = await auxiliar.get(
      ruta(`/reportes/auditoria?desde=${hoy}&hasta=${hoy}&sistema=true`),
    )
    expect(sistema.status()).toBe(403)
    await admin.dispose()
    await auxiliar.dispose()
  })
})
