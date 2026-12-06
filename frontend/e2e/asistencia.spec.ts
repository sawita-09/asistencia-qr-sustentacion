import { cerrarSesion, ENTORNO, expect, ingresar, test } from './apoyo'

/** Teclea un token como lo haría un lector USB (rápido y con Enter). */
async function leerConLector(page: import('@playwright/test').Page, token: string) {
  await page.getByRole('heading', { name: 'Escáner' }).click()
  await page.keyboard.type(token, { delay: 5 })
  await page.keyboard.press('Enter')
}

test.describe('Asistencia del día (RF-ASI-01 a RF-ASI-12)', () => {
  test('escáner por lector: fallo de red antes y después de confirmar nunca se muestra como éxito falso', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/escaner')
    await page.getByRole('button', { name: 'Ingreso' }).click()

    // 1) La petición nunca llega al servidor: queda «Pendiente de enviar» en la cola del equipo
    //    (N-195) y se envía con la misma clave.
    const enviados: string[] = []
    await page.route('**/api/v1/asistencia/ingresos/qr', async (route) => {
      enviados.push((route.request().postDataJSON() as { operation_id: string }).operation_id)
      await route.abort('connectionfailed')
    })
    await leerConLector(page, ENTORNO.tokenQr)
    const tarjeta = page.getByRole('article').first()
    await expect(tarjeta).toContainText('Pendiente de enviar')
    await expect(tarjeta).not.toContainText('Registrado')
    await page.unroute('**/api/v1/asistencia/ingresos/qr')
    await page.route('**/api/v1/asistencia/ingresos/qr', async (route) => {
      enviados.push((route.request().postDataJSON() as { operation_id: string }).operation_id)
      await route.continue()
    })
    await page
      .getByRole('region', { name: 'Lecturas sin conexión' })
      .getByRole('button', { name: 'Enviar ahora' })
      .click()
    await expect(tarjeta).toContainText('Aguilar Prueba, Ana')
    await expect(tarjeta).toContainText('Registrado')
    expect(enviados).toHaveLength(2)
    expect(enviados[0]).toBe(enviados[1])
    await page.unroute('**/api/v1/asistencia/ingresos/qr')

    // 2) El servidor CONFIRMA un ingreso nuevo pero la respuesta se pierde: el escáner no
    //    reenvía con otra clave; consulta la operación con la misma y muestra «Registrado».
    const confirmados: string[] = []
    const consultas: string[] = []
    await page.route('**/api/v1/asistencia/ingresos/qr', async (route) => {
      confirmados.push((route.request().postDataJSON() as { operation_id: string }).operation_id)
      const respuesta = await route.fetch()
      expect(respuesta.ok(), 'el servidor confirma el ingreso').toBeTruthy()
      await route.abort('connectionfailed')
    })
    await page.route('**/api/v1/operaciones/**', async (route) => {
      consultas.push(route.request().url())
      await route.continue()
    })
    await leerConLector(page, ENTORNO.tokenQr2)
    const tarjeta2 = page.getByRole('article').filter({ hasText: 'Espinoza Prueba, Rosa' })
    await expect(tarjeta2).toContainText('Registrado')
    expect(confirmados).toHaveLength(1)
    expect(consultas.some((url) => url.includes(confirmados[0]!))).toBeTruthy()
    await page.unroute('**/api/v1/asistencia/ingresos/qr')
    await page.unroute('**/api/v1/operaciones/**')
    // Sin duplicados: una nueva lectura del mismo carnet (pasados los 4 s en que el
    // escáner lo ignora) responde que ya estaba registrado.
    await page.waitForTimeout(4_100)
    await leerConLector(page, ENTORNO.tokenQr2)
    await expect(page.getByRole('article').first()).toContainText('Ya estaba registrado')

    // 3) Un token con forma válida pero desconocido se rechaza (RF-QR-05), sin crear nada.
    await leerConLector(page, 'DESCONOCIDO12345678901234')
    await expect(page.getByRole('article').first()).toContainText('no corresponde a ningún carnet')
  })

  test('registro manual: el auxiliar elige la clasificación y la relación la refleja', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/manual')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '1.º A', exact: true })
      .click()
    await page.getByRole('button', { name: 'Puntual: Benites Prueba, Luis' }).click()
    await expect(page.getByText(/Benites Prueba, Luis .*Puntual/)).toBeVisible()
    // Ya no aparece entre los pendientes.
    await expect(page.getByRole('button', { name: 'Puntual: Benites Prueba, Luis' })).toHaveCount(0)
    await page.getByRole('radio', { name: 'Con ingreso' }).click()
    await expect(page.getByText('Benites Prueba, Luis', { exact: true })).toBeVisible()
  })

  test('cierre del día: quien no ingresó queda con falta; el docente ve solo hoy sin documentos', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/cierre')
    const vista = page.getByRole('region', { name: 'Vista previa del cierre' })
    const aula1A = vista.getByRole('listitem').filter({ hasText: '1.º A' })
    await expect(aula1A).toContainText('Lista para cerrar')
    // N-185: casillas por aula; sin marcar, no hay nada que cerrar.
    await expect(page.getByRole('button', { name: /^Cerrar 0 aula/ })).toBeDisabled()
    await vista.getByRole('checkbox', { name: /^1\.º A:/ }).check()
    await page.getByRole('button', { name: 'Cerrar 1 aula' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar ahora' }).click()
    await expect(page.getByText(/1 aula cerrada/)).toBeVisible()
    await expect(aula1A).toContainText('Ya estaba cerrada')
    await expect(vista.getByRole('checkbox', { name: /^1\.º A:/ })).toBeDisabled()

    await page.goto('/asistencia/relacion')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '1.º A', exact: true })
      .click()
    const tabla = page.getByRole('table')
    await expect(tabla.getByRole('row', { name: /Cruz Prueba/ })).toContainText('Falta')
    await expect(tabla.getByRole('row', { name: /Benites Prueba/ })).toContainText('Puntual')
    await expect(tabla.getByRole('row', { name: /Cruz Prueba/ })).toContainText('90000003')

    await cerrarSesion(page)
    await ingresar(page, 'docente')
    await page.goto('/asistencia/relacion')
    await expect(page.getByText('Como docente solo puedes ver hoy.')).toBeVisible()
    await expect(page.getByRole('row', { name: /Cruz Prueba/ })).toBeVisible()
    await expect(page.getByText('90000003')).toHaveCount(0)
  })
})
