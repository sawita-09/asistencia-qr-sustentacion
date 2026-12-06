import {
  cerrarSesion,
  desplegarMenu,
  expect,
  ingresar,
  saludo,
  test,
  ultimoCorreoPara,
} from './apoyo'

test.describe('Invitación durable y activación (RF-ACC-04)', () => {
  test('el administrador invita; la persona activa su cuenta desde el correo e ingresa', async ({
    page,
  }) => {
    const correo = `nuevo.${Date.now()}@e2e.local`
    await ingresar(page, 'admin')
    await page.goto('/personal')
    await page.getByRole('button', { name: 'Invitar personal' }).click()
    const dialogo = page.getByRole('dialog')
    await dialogo.getByLabel('Correo electrónico').fill(correo)
    await dialogo.getByLabel('Nombres').fill('Nuevo')
    await dialogo.getByLabel('Apellidos').fill('Auxiliar E2E')
    await dialogo.getByLabel('Auxiliar').check()
    await dialogo.getByRole('button', { name: 'Enviar invitación' }).click()
    await expect(page.getByRole('region', { name: 'Lista del personal' })).toContainText(correo)

    // El mismo correo no se invita dos veces (409 del servidor, sin crear nada).
    await page.getByRole('button', { name: 'Invitar personal' }).click()
    await dialogo.getByLabel('Correo electrónico').fill(correo)
    await dialogo.getByLabel('Nombres').fill('Nuevo')
    await dialogo.getByLabel('Apellidos').fill('Repetido')
    await dialogo.getByLabel('Docente').check()
    await dialogo.getByRole('button', { name: 'Enviar invitación' }).click()
    await expect(dialogo.getByText('Ya existe una cuenta con ese correo.')).toBeVisible()
    await dialogo.getByRole('button', { name: 'Cancelar' }).click()
    await cerrarSesion(page)

    const mensaje = await ultimoCorreoPara(correo)
    // Asunto común y cuerpo del personal (N-106).
    expect(mensaje.asunto).toBe('Activa tu cuenta — Sistema de asistencia Alfonso Ugarte')
    expect(mensaje.texto).toContain('Se creó una cuenta para ti')
    const enlace = mensaje.enlaces.find((e) => e.includes('type=invite'))
    expect(enlace, 'el correo trae el enlace de invitación').toBeTruthy()
    await page.goto(enlace!)
    await expect(page.getByRole('heading', { name: 'Activar tu cuenta' })).toBeVisible()
    await page.getByLabel('Contraseña nueva').fill('NuevaClave2026')
    await page.getByLabel('Repite la contraseña').fill('NuevaClave2026')
    await page.getByRole('button', { name: 'Activar cuenta' }).click()
    await expect(page.getByRole('heading', { name: saludo('Nuevo') })).toBeVisible()
    const menu = page.getByRole('navigation', { name: 'Principal' })
    await desplegarMenu(page, 'Registrar asistencia')
    await expect(menu.getByRole('link', { name: 'Escáner' })).toBeVisible()
    await expect(menu.getByRole('link', { name: 'Personal' })).toHaveCount(0)
  })
})
