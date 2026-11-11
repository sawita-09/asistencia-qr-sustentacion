import {
  cerrarSesion,
  expect,
  registrarFamilia,
  test,
  activarFamilia,
  ultimoCorreoPara,
} from './apoyo'

/**
 * «Mis datos» del apoderado (N-213): cambia su celular y su correo; el correo con el cambio
 * seguro de Auth (un enlace al correo actual y otro al nuevo, plantilla cambio_correo.html).
 * Estudiante de la semilla: Cruz Prueba (DNI 90000003, 1.º A).
 */
const ASUNTO = 'Confirma el cambio de correo — Sistema de asistencia Alfonso Ugarte'

test('el apoderado cambia su celular y su correo, que se confirma en los dos correos', async ({
  page,
}) => {
  const marca = Date.now()
  const actual = await registrarFamilia(`Datos${marca}`, {
    estudiante: '90000003',
    fecha_nacimiento: '2012-05-01',
    grado: 1,
    seccion: 'A',
  })
  const nuevo = `nuevo.${marca}@familia.e2e`
  await activarFamilia(page, actual)

  await page.getByRole('link', { name: 'Mis datos' }).click()
  await expect(page.getByRole('heading', { name: 'Mis datos', level: 1 })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Tus datos' })).toContainText('41234567')

  // Celular.
  await page.getByLabel('Tu celular').fill('923 456 789')
  await page.getByRole('button', { name: 'Guardar celular' }).click()
  await expect(page.getByText('Celular actualizado.')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Tu celular')).toHaveValue('923456789')

  // Correo: pedido, pendiente y confirmado en los dos correos.
  await page.getByLabel('Correo nuevo').fill(nuevo)
  await page.getByRole('button', { name: 'Cambiar correo' }).click()
  await expect(page.getByText(/Te enviamos un enlace a tu correo actual/)).toBeVisible()
  await expect(
    page.getByText(`Falta confirmar el cambio a ${nuevo}`, { exact: false }),
  ).toBeVisible()

  const alActual = await ultimoCorreoPara(actual, ASUNTO)
  const alNuevo = await ultimoCorreoPara(nuevo, ASUNTO)
  expect(alActual.texto).toContain(nuevo)
  const enlaceActual = alActual.enlaces.find((e) => e.includes('type=email_change'))
  const enlaceNuevo = alNuevo.enlaces.find((e) => e.includes('type=email_change'))
  expect(enlaceActual, 'el correo actual trae el enlace').toBeTruthy()
  expect(enlaceNuevo, 'el correo nuevo trae el enlace').toBeTruthy()
  expect(enlaceActual).toContain('/confirmar-correo?token_hash=')

  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(/\/ingresar$/)
  await page.goto(enlaceActual!)
  await expect(page.getByText(/abre también el enlace que llegó al otro correo/)).toBeVisible()
  await expect(page).toHaveURL(/\/confirmar-correo$/)
  await page.goto(enlaceNuevo!)
  await expect(page.getByText(/tu correo cambió/)).toBeVisible()
  // Un enlace ya usado no vale dos veces.
  await page.goto(enlaceNuevo!)
  await expect(page.getByText(/El enlace venció, ya se usó o no es válido/)).toBeVisible()

  // Ingresa con el correo nuevo y la misma contraseña; el viejo ya no sirve.
  await page.goto('/ingresar')
  await page.getByLabel('Correo electrónico').fill(actual)
  await page.getByLabel('Contraseña', { exact: true }).fill('FamiliaE2E2026')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByLabel('Correo electrónico').fill(nuevo)
  await page.getByLabel('Contraseña', { exact: true }).fill('FamiliaE2E2026')
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: 'Mi familia', level: 1 })).toBeVisible()
  await page.getByRole('link', { name: 'Mis datos' }).click()
  await expect(page.getByRole('region', { name: 'Correo' })).toContainText(nuevo)
  await expect(page.getByText(/Falta confirmar el cambio/)).toHaveCount(0)
})
