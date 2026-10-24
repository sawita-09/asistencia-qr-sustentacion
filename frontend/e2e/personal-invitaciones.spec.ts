import { correosPara, expect, ingresar, test } from './apoyo'

/**
 * Invitaciones y filtros del personal (F13a: N-171, N-172, N-174). El correo real lo captura
 * Mailpit en la pila e2e; nunca sale un correo.
 */
test.describe('Invitaciones y filtros del personal (F13a)', () => {
  test('el administrador reenvía una invitación, la cancela y vuelve a invitar el mismo correo', async ({
    page,
  }) => {
    const correo = `equivocado.${Date.now()}@e2e.local`
    await ingresar(page, 'admin')
    await page.goto('/personal')
    await page.getByRole('button', { name: 'Invitar personal' }).click()
    const dialogo = page.getByRole('dialog')
    await dialogo.getByLabel('Correo electrónico').fill(correo)
    await dialogo.getByLabel('Nombres').fill('Mal')
    await dialogo.getByLabel('Apellidos').fill('Escrito E2E')
    await dialogo.getByLabel('Docente').check()
    await dialogo.getByRole('button', { name: 'Enviar invitación' }).click()
    const lista = page.getByRole('region', { name: 'Lista del personal' })
    await expect(lista).toContainText(correo)
    await expect.poll(() => correosPara(correo), { timeout: 20_000 }).toBe(1)

    // Reenviar (N-172): llega otro correo y el botón descansa un minuto.
    const reenviar = lista
      .getByRole('button', { name: 'Reenviar la invitación de Mal Escrito E2E' })
      .first()
    await reenviar.click()
    await expect(page.getByText(`Invitación reenviada a ${correo}.`)).toBeVisible()
    await expect(reenviar).toBeDisabled()
    await expect.poll(() => correosPara(correo), { timeout: 20_000 }).toBe(2)

    // Cancelar (N-171): con motivo; la cuenta pendiente desaparece.
    await lista
      .getByRole('button', { name: 'Cancelar la invitación de Mal Escrito E2E' })
      .first()
      .click()
    const cancelar = page.getByRole('dialog', { name: 'Cancelar invitación' })
    await cancelar.getByLabel(/Motivo/).fill('El correo estaba mal escrito')
    await cancelar.getByRole('button', { name: 'Cancelar invitación' }).click()
    await expect(page.getByText('Invitación de Mal Escrito E2E cancelada.')).toBeVisible()
    await expect(lista).not.toContainText(correo)

    // El mismo correo se puede invitar otra vez (para corregir, se cancela y se invita).
    await page.getByRole('button', { name: 'Invitar personal' }).click()
    await dialogo.getByLabel('Correo electrónico').fill(correo)
    await dialogo.getByLabel('Nombres').fill('Bien')
    await dialogo.getByLabel('Apellidos').fill('Escrito E2E')
    await dialogo.getByLabel('Docente').check()
    await dialogo.getByRole('button', { name: 'Enviar invitación' }).click()
    await expect(lista).toContainText('Escrito E2E, Bien')
  })

  test('las cajas de Inicio abren el personal filtrado por rol (N-174)', async ({ page }) => {
    await ingresar(page, 'admin')
    await page.getByRole('link', { name: /Docentes registrados/ }).click()
    await expect(page).toHaveURL(/\/personal\?rol=DOCENTE&estado=ACTIVA$/)
    const filtro = page.getByRole('group', { name: 'Filtrar por rol' })
    await expect(filtro.getByRole('button', { name: /Docentes/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const lista = page.getByRole('region', { name: 'Lista del personal' })
    await expect(lista).toContainText('docente@e2e.local')
    await expect(lista).not.toContainText('auxiliar@e2e.local')

    await filtro.getByRole('button', { name: /Auxiliares/ }).click()
    await expect(page).toHaveURL(/rol=AUXILIAR/)
    await expect(lista).toContainText('auxiliar@e2e.local')
    await expect(lista).not.toContainText('docente@e2e.local')
  })
})
