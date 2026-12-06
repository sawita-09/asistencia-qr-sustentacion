import type { APIRequestContext } from '@playwright/test'

import { apiComo, expect, hoyLima, ingresar, nuevoOperationId, ruta, test } from './apoyo'

/**
 * La ficha del estudiante como centro (F13c: N-178). Se registra un estudiante propio para que
 * su suspensión no afecte a las demás pruebas.
 */
const APELLIDOS = `Ficha E2E ${Date.now()}`
let estudianteId = ''

async function post(contexto: APIRequestContext, camino: string, datos: object) {
  const respuesta = await contexto.post(ruta(camino), {
    data: { operation_id: nuevoOperationId(), ...datos },
  })
  expect(respuesta.ok(), `${camino}: ${await respuesta.text()}`).toBeTruthy()
  return respuesta.json()
}

test.describe.serial('Ficha del estudiante (F13c)', () => {
  test.beforeAll(async () => {
    const auxiliar = await apiComo('auxiliar')
    const anios = (await (await auxiliar.get(ruta('/anios'))).json()) as {
      id: string
      estado: string
    }[]
    const activo = anios.find((a) => a.estado === 'ACTIVO')!
    const aulas = (await (await auxiliar.get(ruta(`/anios/${activo.id}/aulas`))).json()) as {
      id: string
      nombre: string
    }[]
    const registro = (await post(auxiliar, '/estudiantes', {
      apellidos: APELLIDOS,
      nombres: 'Sara',
      fecha_nacimiento: '2012-03-04',
      tipo_documento: 'DNI',
      numero_documento: String(96_000_000 + Math.floor(Math.random() * 999_999)),
      aula_id: aulas.find((a) => a.nombre === '2.º A')!.id,
      fecha_efectiva: hoyLima(),
    })) as { estudiante: { id: string } }
    estudianteId = registro.estudiante.id
    await auxiliar.dispose()
  })

  test('el auxiliar suspende desde la ficha, ve el estado arriba y abre «Corregir asistencia»', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto(`/estudiantes/${estudianteId}`)
    await expect(page.getByRole('heading', { name: `${APELLIDOS}, Sara` })).toBeVisible()

    const suspensiones = page.getByRole('region', { name: 'Suspensiones' })
    await suspensiones.getByRole('button', { name: 'Registrar suspensión' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Registrar suspensión' })
    await dialogo.getByLabel('Desde').fill(hoyLima())
    await dialogo.getByLabel('Hasta').fill(hoyLima())
    await dialogo.getByLabel('Referencia').fill('Acta E2E 1')
    await dialogo.getByLabel('Motivo').fill('Prueba de punta a punta')
    await dialogo.getByRole('button', { name: 'Registrar' }).click()
    await expect(page.getByText(/Suspendido hasta el/)).toBeVisible()
    // Levantar es solo del administrador (§5).
    await expect(suspensiones.getByRole('button', { name: 'Levantar' })).toHaveCount(0)

    await page.getByRole('main').getByRole('link', { name: 'Corregir asistencia' }).click()
    await expect(page).toHaveURL(new RegExp(`/asistencia/correccion\\?estudiante=${estudianteId}`))
    await expect(page.getByRole('heading', { name: 'Corregir asistencia' })).toBeVisible()
    await expect(page.getByText(`${APELLIDOS}, Sara`).first()).toBeVisible()
  })

  test('el administrador levanta la suspensión desde la ficha', async ({ page }) => {
    await ingresar(page, 'admin')
    await page.goto(`/estudiantes/${estudianteId}`)
    await expect(page.getByText(/Suspendido hasta el/)).toBeVisible()
    await page
      .getByRole('region', { name: 'Suspensiones' })
      .getByRole('button', { name: 'Levantar' })
      .click()
    const dialogo = page.getByRole('dialog', { name: 'Levantar la suspensión' })
    await dialogo.getByLabel('Motivo').fill('Se registró por error en la prueba')
    await dialogo.getByRole('button', { name: 'Levantar' }).click()
    await expect(page.getByText('Suspensión levantada.')).toBeVisible()
    await expect(page.getByText(/Suspendido hasta el/)).toHaveCount(0)
  })

  test('desde la relación diaria, «Corregir» abre ese día de ese estudiante', async ({ page }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/relacion')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '2.º A', exact: true })
      .click()
    await page.getByRole('link', { name: `Corregir: ${APELLIDOS}, Sara` }).click()
    await expect(page).toHaveURL(
      new RegExp(`/asistencia/correccion\\?estudiante=${estudianteId}&fecha=${hoyLima()}`),
    )
    await expect(page.getByLabel('Fecha')).toHaveValue(hoyLima())
  })
})
