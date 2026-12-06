import type { APIRequestContext } from '@playwright/test'

import { apiComo, expect, hoyLima, ingresar, nuevoOperationId, ruta, test } from './apoyo'

/**
 * Lo que hay que mirar hoy, en Inicio (F13c-2: N-180). Se registra un estudiante propio para que
 * su suspensión y su justificación no afecten a otras pruebas.
 */
const APELLIDOS = `Inicio E2E ${Date.now()}`
let estudianteId = ''

async function post(contexto: APIRequestContext, camino: string, datos: object) {
  const respuesta = await contexto.post(ruta(camino), {
    data: { operation_id: nuevoOperationId(), ...datos },
  })
  expect(respuesta.ok(), `${camino}: ${await respuesta.text()}`).toBeTruthy()
  return respuesta.json()
}

test.describe.serial('Inicio: para revisar hoy (F13c-2)', () => {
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
      nombres: 'Tomás',
      fecha_nacimiento: '2012-06-07',
      tipo_documento: 'DNI',
      numero_documento: String(97_000_000 + Math.floor(Math.random() * 999_999)),
      aula_id: aulas.find((a) => a.nombre === '2.º A')!.id,
      fecha_efectiva: hoyLima(),
    })) as { estudiante: { id: string } }
    estudianteId = registro.estudiante.id
    await post(auxiliar, '/asistencia/suspensiones', {
      estudiante_id: estudianteId,
      desde: hoyLima(),
      hasta: hoyLima(),
      referencia: 'Acta E2E Inicio',
      motivo: 'Prueba de punta a punta',
    })
    await post(auxiliar, '/asistencia/justificaciones', {
      estudiante_id: estudianteId,
      fechas: [hoyLima()],
      alcance: 'TARDANZA',
      referencia: 'Cita médica E2E',
    })
    await auxiliar.dispose()
  })

  test('el auxiliar ve en Inicio a los suspendidos y las últimas justificaciones, y llega a cada lista', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    const suspendidos = page.getByRole('link', { name: /Suspendidos hoy/ })
    await expect(suspendidos).toContainText(/[1-9]/)
    const recientes = page.getByRole('region', { name: 'Últimas justificaciones' })
    await expect(recientes).toContainText(`${APELLIDOS}, Tomás`)
    await expect(recientes).toContainText('2.º A')

    await suspendidos.click()
    await expect(page.getByRole('heading', { name: 'Suspensiones' })).toBeVisible()
    const fila = page.getByRole('row', { name: new RegExp(`${APELLIDOS}, Tomás`) })
    await expect(fila).toContainText('Acta E2E Inicio')
    await fila.getByRole('link', { name: `${APELLIDOS}, Tomás` }).click()
    await expect(page.getByText(/Suspendido hasta el/)).toBeVisible()

    await page.goto('/')
    await page.getByRole('link', { name: 'Ver todas' }).click()
    await expect(page.getByRole('heading', { name: 'Justificaciones', exact: true })).toBeVisible()
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '1.º A', exact: true })
      .click()
    await expect(page.getByRole('row', { name: new RegExp(APELLIDOS) })).toHaveCount(0)
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '2.º A', exact: true })
      .click()
    await expect(page.getByRole('row', { name: new RegExp(APELLIDOS) })).toContainText('Tardanza')
  })

  test('el docente no ve las cajas de revisión', async ({ page }) => {
    await ingresar(page, 'docente')
    await expect(page.getByRole('link', { name: /Suspendidos hoy/ })).toHaveCount(0)
    await expect(page.getByText('Últimas justificaciones')).toHaveCount(0)
  })
})
