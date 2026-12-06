import {
  apiComo,
  CUENTAS,
  desplegarMenu,
  expect,
  ingresar,
  ruta,
  saludo,
  test,
  tokenDeAuth,
} from './apoyo'

test.describe('Acceso del personal (RF-ACC-01, RF-ACC-04, RF-ACC-06, RF-ACC-07)', () => {
  test('cada rol ingresa y ve solo su menú; cerrar sesión cambia de operador', async ({ page }) => {
    await ingresar(page, 'docente')
    const menu = page.getByRole('navigation', { name: 'Principal' })
    await expect(menu.getByRole('link', { name: 'Asistencia del día' })).toBeVisible()
    await expect(menu.getByRole('link', { name: 'Escáner' })).toHaveCount(0)
    await expect(menu.getByRole('link', { name: 'Personal' })).toHaveCount(0)
    // Una ruta de administrador escrita a mano vuelve al inicio (y la API la niega).
    await page.goto('/personal')
    await expect(page.getByRole('heading', { name: saludo(CUENTAS.docente.nombres) })).toBeVisible()

    await page.getByRole('button', { name: 'Cerrar sesión / cambiar operador' }).click()
    await expect(
      page.getByText('La siguiente persona puede ingresar con su propia cuenta.'),
    ).toBeVisible()

    await ingresar(page, 'admin')
    await desplegarMenu(page, 'Estudiantes y personal')
    await expect(
      page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Personal' }),
    ).toBeVisible()
  })

  test('una contraseña incorrecta no ingresa y no revela nada más', async ({ page }) => {
    await page.goto('/ingresar')
    await page.getByLabel('Correo electrónico').fill(CUENTAS.auxiliar.correo)
    await page.getByLabel('Contraseña', { exact: true }).fill('incorrecta123')
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await expect(page.getByText('Correo o contraseña incorrectos.')).toBeVisible()
    await expect(page).toHaveURL(/\/ingresar$/)
  })

  test('la API niega por rol aunque se invoque directamente (RF-ACC-07, E-04)', async () => {
    const docente = await apiComo('docente')
    const personal = await docente.get(ruta('/personal'))
    expect(personal.status()).toBe(403)
    const relacionAyer = await docente.get(ruta('/asistencia/relacion'), {
      params: { fecha: '2020-01-01' },
    })
    expect(relacionAyer.status()).toBe(403)
    const estudiantes = (await (await docente.get(ruta('/estudiantes'))).json()) as {
      filas: Record<string, unknown>[]
    }
    // Ve nombre e ID de sus aulas, nunca el documento ni la fecha de nacimiento.
    expect(estudiantes.filas.length).toBeGreaterThan(0)
    for (const fila of estudiantes.filas) {
      expect(fila.documento ?? null).toBeNull()
      expect(fila.fecha_nacimiento ?? null).toBeNull()
    }
    await docente.dispose()

    const auxiliar = await apiComo('auxiliar')
    const reabrir = await auxiliar.post(ruta('/cierres-mensuales/reabrir'), {
      data: {
        operation_id: crypto.randomUUID(),
        aula_id: crypto.randomUUID(),
        mes: '2026-01-01',
        motivo: 'Prueba',
      },
    })
    expect(reabrir.status()).toBe(403)
    await auxiliar.dispose()
  })

  test('sin token la API exige sesión; con el token de Auth pero sin cuenta se niega', async ({
    request,
  }) => {
    const sinToken = await request.get(ruta('/sesion/yo'))
    expect(sinToken.status()).toBe(401)
    const token = await tokenDeAuth('admin')
    const conToken = await request.get(ruta('/sesion/yo'), {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(conToken.ok()).toBeTruthy()
    // Un usuario que existe en Auth pero no tiene cuenta del personal no obtiene nada.
    const ajeno = { Authorization: `Bearer ${await tokenDeAuth('sinCuenta')}` }
    for (const respuesta of [
      await request.post(ruta('/sesion/iniciar'), { headers: ajeno }),
      await request.get(ruta('/estudiantes'), { headers: ajeno }),
    ]) {
      expect([401, 403]).toContain(respuesta.status())
    }
  })
})

test('el sitio sirve la CSP y las cabeceras de seguridad (Base §11.2, D03)', async ({ page }) => {
  const respuesta = await page.goto('/ingresar')
  const cabeceras = respuesta!.headers()
  expect(cabeceras['content-security-policy']).toContain("script-src 'self'")
  expect(cabeceras['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(cabeceras['referrer-policy']).toBe('no-referrer')
  expect(cabeceras['x-frame-options']).toBe('DENY')
})
