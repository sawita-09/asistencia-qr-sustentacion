import type { Page } from '@playwright/test'

import {
  apiComo,
  correosPara,
  expect,
  nuevoOperationId,
  ruta,
  test,
  ultimoCorreoPara,
} from './apoyo'

/**
 * Cuentas de familia (F11a, N-97 a N-119, ADR-14). Estudiantes de la semilla: Cruz
 * Prueba (DNI 90000003, 1.º A) y Díaz Prueba (DNI 90000004, 1.º B), nacidos el
 * 01/05/2012. Cada prueba usa su propia IP ficticia para que los límites de intentos
 * (N-112) no se mezclen entre pruebas ni entre ejecuciones.
 */

const MARCA = Date.now()

async function conIpPropia(page: Page) {
  await page.setExtraHTTPHeaders({
    'X-Cliente-IP': `10.${MARCA % 250}.${Math.floor(Math.random() * 250)}.1`,
  })
}

async function llenarRegistro(page: Page, correo: string, nacimiento: string) {
  await page.goto('/ingresar')
  await page.getByRole('link', { name: 'Crear cuenta nueva' }).click()
  await expect(page.getByRole('heading', { name: 'Crear cuenta de apoderado' })).toBeVisible()
  await page.getByLabel('Nombres').fill('Rosa')
  await page.getByLabel('Apellidos').fill('Cruz Familia')
  await page.getByLabel('Correo electrónico').fill(correo)
  await page.getByLabel('Número').fill('41234567')
  await page.getByLabel('Celular').fill('987 654 321')
  await page.getByLabel(/DNI, carné de extranjería/).fill('90000003')
  await page.getByLabel('Fecha de nacimiento').fill(nacimiento)
  await page.getByLabel('Grado').selectOption('1')
  await page.getByLabel('Sección').fill('a')
  await page.getByText('Leer el aviso de privacidad').click()
  await expect(page.getByText(/BORRADOR/)).toBeVisible()
  await page.getByLabel(/Leí y acepto/).check()
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
}

async function agregarEstudiante(page: Page, documento: string, seccion: string) {
  await page.getByRole('button', { name: 'Agregar estudiante' }).click()
  const dialogo = page.getByRole('dialog', { name: 'Agregar estudiante' })
  await dialogo.getByLabel(/DNI, carné de extranjería/).fill(documento)
  await dialogo.getByLabel('Fecha de nacimiento').fill('2012-05-01')
  await dialogo.getByLabel('Grado').selectOption('1')
  await dialogo.getByLabel('Sección').fill(seccion)
  return dialogo
}

test.describe('Cuentas de familia (F11a)', () => {
  test('el apoderado se registra con su primer hijo, activa su cuenta y agrega otro', async ({
    page,
  }) => {
    await conIpPropia(page)
    const correo = `rosa.${MARCA}@familia.e2e`
    await llenarRegistro(page, correo, '2012-05-01')
    await expect(page.getByRole('heading', { name: 'Revisa tu correo' })).toBeVisible()
    await expect(page.getByText(correo)).toBeVisible()

    const mensaje = await ultimoCorreoPara(correo)
    expect(mensaje.asunto).toBe('Activa tu cuenta — Sistema de asistencia Alfonso Ugarte')
    expect(mensaje.texto).toContain('Activa tu cuenta de apoderado')
    const enlace = mensaje.enlaces.find((e) => e.includes('type=invite'))
    expect(enlace, 'el correo trae el enlace de activación').toBeTruthy()
    await page.goto(enlace!)
    await page.getByLabel('Contraseña nueva').fill('FamiliaE2E2026')
    await page.getByLabel('Repite la contraseña').fill('FamiliaE2E2026')
    await page.getByRole('button', { name: 'Activar cuenta' }).click()

    // Solo su pantalla, sin el menú del personal (ADR-14).
    await expect(page.getByRole('heading', { name: 'Mi familia' })).toBeVisible()
    await expect(page).toHaveURL(/\/familia$/)
    await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(0)
    const solicitudes = page.getByRole('list', { name: 'Solicitudes' })
    await expect(solicitudes).toContainText('Pendiente de aprobación')
    await expect(solicitudes).toContainText('Estudiante de 1.º A')
    // N-114: sin el nombre del estudiante hasta que se apruebe.
    await expect(solicitudes).not.toContainText('Cruz Prueba')
    await page.goto('/asistencia/escaner')
    await expect(page).toHaveURL(/\/familia$/)

    // Otro hijo (N-102), sin repetir sus datos.
    const dialogo = await agregarEstudiante(page, '90000004', 'B')
    await expect(dialogo.getByText('Tus datos de apoderado')).toHaveCount(0)
    await dialogo.getByRole('button', { name: 'Enviar solicitud' }).click()
    await expect(page.getByText(/Solicitud enviada/)).toBeVisible()
    await expect(solicitudes.getByRole('listitem')).toHaveCount(2)
    await expect(solicitudes).toContainText('Estudiante de 1.º B')
  })

  test('si los datos del hijo no coinciden, no se crea nada ni se envía correo (N-100)', async ({
    page,
  }) => {
    await conIpPropia(page)
    const correo = `nadie.${MARCA}@familia.e2e`
    await llenarRegistro(page, correo, '2012-05-02')
    await expect(page.getByText(/No pudimos verificar los datos del estudiante/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Crear cuenta de apoderado' })).toBeVisible()
    await page.waitForTimeout(1500)
    expect(await correosPara(correo)).toBe(0)
  })

  test('el personal que es padre agrega a su hijo desde su sesión (N-117)', async ({ page }) => {
    await conIpPropia(page)
    // Una persona del personal nueva en cada ejecución: así siempre es su primera vez.
    const correo = `docente.padre.${MARCA}@e2e.local`
    const admin = await apiComo('admin')
    const invitacion = await admin.post(ruta('/personal'), {
      data: {
        operation_id: nuevoOperationId(),
        correo,
        nombres: 'Pedro',
        apellidos: 'Padre E2E',
        roles: ['DOCENTE'],
      },
    })
    expect(invitacion.status(), await invitacion.text()).toBe(201)
    const enlace = (await ultimoCorreoPara(correo)).enlaces.find((e) => e.includes('type=invite'))
    await page.goto(enlace!)
    await page.getByLabel('Contraseña nueva').fill('PadreE2E2026')
    await page.getByLabel('Repite la contraseña').fill('PadreE2E2026')
    await page.getByRole('button', { name: 'Activar cuenta' }).click()
    const menu = page.getByRole('navigation', { name: 'Principal' })
    await expect(menu.getByRole('link', { name: 'Mi familia' })).toBeVisible()

    await menu.getByRole('link', { name: 'Mi familia' }).click()
    const dialogo = await agregarEstudiante(page, '90000003', 'A')
    await dialogo.getByLabel('Parentesco').selectOption('PADRE')
    await expect(dialogo.getByText('Tus datos de apoderado')).toBeVisible()
    await dialogo.getByLabel('Número').fill('41112222')
    await dialogo.getByLabel('Celular').fill('912345678')
    await dialogo.getByLabel(/Leí y acepto/).check()
    await dialogo.getByRole('button', { name: 'Enviar solicitud' }).click()
    await expect(page.getByText(/Solicitud enviada/)).toBeVisible()
    await expect(page.getByRole('list', { name: 'Solicitudes' })).toContainText(
      'Pendiente de aprobación',
    )
    // Sigue siendo docente: conserva su menú.
    await expect(menu.getByRole('link', { name: 'Incidencias' })).toBeVisible()

    // Con su correo del personal no usa el registro público.
    await page.getByRole('button', { name: 'Cerrar sesión / cambiar operador' }).click()
    await llenarRegistro(page, correo, '2012-05-01')
    await expect(page.getByText(/Ya tienes una cuenta: ingresa y agrega a tu hijo/)).toBeVisible()
  })
})
