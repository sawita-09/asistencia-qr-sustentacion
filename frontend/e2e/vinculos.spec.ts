import { request, type Page } from '@playwright/test'

import { apiComo, expect, ingresar, nuevoOperationId, ruta, test, ultimoCorreoPara } from './apoyo'

/**
 * Bandeja de vínculos (F11b, RF-APO-03, RF-APO-04, N-118, N-120 a N-132). Estudiantes de
 * la semilla, nacidos el 01/05/2012: Aguilar (90000001, 1.º A), Benites (90000002, 1.º A)
 * y Espinoza (90000005, 1.º B). Cada ejecución usa apellidos y una IP propios.
 */

const MARCA = Date.now()

/** Registro público por la API (en pruebas no se verifica el CAPTCHA, N-113). */
async function registrar(apellidos: string, dni: string, seccion: string): Promise<string> {
  const correo = `${apellidos.toLowerCase()}@familia.e2e`
  const contexto = await request.newContext({
    extraHTTPHeaders: { 'X-Cliente-IP': `10.20.${MARCA % 250}.${Math.floor(Math.random() * 250)}` },
  })
  const respuesta = await contexto.post(ruta('/familia/registro'), {
    data: {
      operation_id: nuevoOperationId(),
      captcha: 'sin-captcha',
      correo,
      nombres: 'Rosa',
      apellidos,
      tipo_documento: 'DNI',
      numero_documento: '41234567',
      telefono: '987654321',
      privacidad_version: (await (await contexto.get(ruta('/familia/aviso-privacidad'))).json())
        .version,
      estudiante: dni,
      fecha_nacimiento: '2012-05-01',
      grado: 1,
      seccion,
      parentesco: 'MADRE',
    },
  })
  expect(respuesta.status(), await respuesta.text()).toBe(201)
  await contexto.dispose()
  return correo
}

/** Activa la cuenta desde el correo y deja a la familia en «Mi familia». */
async function activar(page: Page, correo: string) {
  const enlace = (await ultimoCorreoPara(correo)).enlaces.find((e) => e.includes('type=invite'))
  await page.goto(enlace!)
  await page.getByLabel('Contraseña nueva').fill('FamiliaE2E2026')
  await page.getByLabel('Repite la contraseña').fill('FamiliaE2E2026')
  await page.getByRole('button', { name: 'Activar cuenta' }).click()
  await expect(page.getByRole('heading', { name: 'Mi familia' })).toBeVisible()
}

/** Abre la solicitud de quien tenga esos apellidos en la bandeja. */
async function abrirSolicitud(page: Page, apellidos: string) {
  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: /Solicitudes de apoderados/ })
    .click()
  await page.getByLabel('Buscar').fill(apellidos)
  const fila = page
    .getByRole('list', { name: 'Solicitudes' })
    .getByRole('listitem')
    .filter({ hasText: apellidos })
  await fila.getByRole('link').click()
  await expect(page.getByRole('heading', { name: new RegExp(apellidos) })).toBeVisible()
}

test.describe('Vínculos de apoderados (F11b)', () => {
  test('el auxiliar aprueba con verificación, la familia ve a su hija y deja de verla al revocar', async ({
    browser,
  }) => {
    const apellidos = `Aprob${MARCA}`
    const correo = await registrar(apellidos, '90000001', 'A')
    const familia = await browser.newPage()
    await activar(familia, correo)
    const solicitudes = familia.getByRole('list', { name: 'Solicitudes' })
    await expect(solicitudes).not.toContainText('Aguilar Prueba')

    const auxiliar = await browser.newPage()
    await ingresar(auxiliar, 'auxiliar')
    await expect(auxiliar.getByRole('link', { name: /Solicitudes de apoderados/ })).toContainText(
      'pendientes',
    )
    await abrirSolicitud(auxiliar, apellidos)
    await expect(auxiliar.getByText('987654321')).toBeVisible()
    await auxiliar.getByRole('button', { name: 'Aprobar' }).click()
    const dialogo = auxiliar.getByRole('dialog', { name: 'Aprobar solicitud' })
    await dialogo.getByLabel(/Cómo confirmaste/i).selectOption('LLAMADA')
    await dialogo.getByRole('button', { name: 'Aprobar' }).click()
    await expect(auxiliar.getByText('Solicitud aprobada.')).toBeVisible()
    await expect(auxiliar.getByText('Llamada a su celular registrado')).toBeVisible()

    await familia.reload()
    await expect(solicitudes).toContainText('Aguilar Prueba, Ana')

    // Revocar desde la ficha del estudiante (N-129): deja de verla desde ya (invariante 9).
    await auxiliar.getByRole('link', { name: 'Aguilar Prueba, Ana' }).click()
    const seccion = auxiliar.getByRole('region', { name: 'Apoderados' })
    const fila = seccion.getByRole('listitem').filter({ hasText: apellidos })
    await fila.getByRole('button', { name: 'Revocar' }).click()
    const revocar = auxiliar.getByRole('dialog', { name: 'Revocar vínculo' })
    await revocar.getByLabel('Motivo').fill('Prueba de revocación E2E')
    await revocar.getByRole('button', { name: 'Revocar' }).click()
    await expect(seccion.getByText('Vínculo revocado.')).toBeVisible()

    await familia.reload()
    await expect(solicitudes).not.toContainText('Aguilar Prueba')
    await expect(solicitudes).toContainText('El vínculo ya no está vigente')
    await expect(solicitudes).not.toContainText('Prueba de revocación E2E')
    await familia.close()
    await auxiliar.close()
  })

  test('un rechazo muestra a la familia un texto fijo, sin el motivo interno (N-121)', async ({
    browser,
  }) => {
    const apellidos = `Rech${MARCA}`
    const correo = await registrar(apellidos, '90000005', 'B')
    const familia = await browser.newPage()
    await activar(familia, correo)

    const auxiliar = await browser.newPage()
    await ingresar(auxiliar, 'auxiliar')
    await abrirSolicitud(auxiliar, apellidos)
    await auxiliar.getByRole('button', { name: 'Rechazar' }).click()
    const dialogo = auxiliar.getByRole('dialog', { name: 'Rechazar solicitud' })
    await dialogo.getByLabel('Motivo').fill('No coincide con la ficha de matrícula')
    await dialogo.getByRole('button', { name: 'Rechazar' }).click()
    await expect(auxiliar.getByText('Solicitud rechazada.')).toBeVisible()

    await familia.reload()
    const solicitudes = familia.getByRole('list', { name: 'Solicitudes' })
    await expect(solicitudes).toContainText('No se pudo aprobar. Acércate a la institución.')
    await expect(solicitudes).not.toContainText('ficha de matrícula')
    await familia.close()
    await auxiliar.close()
  })

  test('no se aprueba a quien no confirmó su correo (N-132) ni la propia solicitud (N-118)', async ({
    page,
  }) => {
    // Familia registrada que todavía no abrió el enlace.
    const apellidos = `Sinconf${MARCA}`
    await registrar(apellidos, '90000002', 'A')
    await ingresar(page, 'auxiliar')
    await abrirSolicitud(page, apellidos)
    await expect(
      page.getByText('Todavía no confirmó su correo. Podrás aprobarla cuando lo haga.'),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Aprobar' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Aprobar solicitud' })
    await dialogo.getByLabel(/Cómo confirmaste/i).selectOption('PRESENCIAL')
    await dialogo.getByRole('button', { name: 'Aprobar' }).click()
    await expect(dialogo.getByText(/todavía no confirmó su correo/)).toBeVisible()
    await dialogo.getByRole('button', { name: 'Cancelar' }).click()
    await page.getByRole('button', { name: 'Cerrar sesión / cambiar operador' }).click()

    // Un auxiliar que es padre: su propia solicitud no se puede aprobar desde su cuenta.
    const correo = `aux.padre.${MARCA}@e2e.local`
    const admin = await apiComo('admin')
    const invitacion = await admin.post(ruta('/personal'), {
      data: {
        operation_id: nuevoOperationId(),
        correo,
        nombres: 'Pablo',
        apellidos: `Padre${MARCA}`,
        roles: ['AUXILIAR'],
      },
    })
    expect(invitacion.status(), await invitacion.text()).toBe(201)
    const enlace = (await ultimoCorreoPara(correo)).enlaces.find((e) => e.includes('type=invite'))
    await page.goto(enlace!)
    await page.getByLabel('Contraseña nueva').fill('PadreE2E2026')
    await page.getByLabel('Repite la contraseña').fill('PadreE2E2026')
    await page.getByRole('button', { name: 'Activar cuenta' }).click()
    const menu = page.getByRole('navigation', { name: 'Principal' })
    await menu.getByRole('link', { name: 'Mi familia' }).click()
    await page.getByRole('button', { name: 'Agregar estudiante' }).click()
    const agregar = page.getByRole('dialog', { name: 'Agregar estudiante' })
    await agregar.getByLabel('Número').fill('41112222')
    await agregar.getByLabel('Celular').fill('912345678')
    await agregar.getByLabel(/DNI, carné de extranjería/).fill('90000002')
    await agregar.getByLabel('Fecha de nacimiento').fill('2012-05-01')
    await agregar.getByLabel('Grado').selectOption('1')
    await agregar.getByLabel('Sección').fill('A')
    await agregar.getByLabel('Parentesco').selectOption('PADRE')
    await agregar.getByLabel(/Leí y acepto/).check()
    await agregar.getByRole('button', { name: 'Enviar solicitud' }).click()
    await expect(page.getByText(/Solicitud enviada/)).toBeVisible()

    await abrirSolicitud(page, `Padre${MARCA}`)
    await expect(page.getByText(/debe aprobarla otra persona/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Aprobar' })).toHaveCount(0)
  })
})
