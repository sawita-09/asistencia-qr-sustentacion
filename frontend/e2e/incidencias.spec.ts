import type { APIRequestContext } from '@playwright/test'

import { apiComo, expect, hoyLima, ingresar, nuevoOperationId, ruta, test } from './apoyo'

/**
 * Incidencias docentes (F10e, §6.12, N-84 a N-96). El docente de la semilla es
 * tutor de 1.º A. Cada ejecución usa un texto propio para encontrar sus casos,
 * porque la pila puede conservar casos de ejecuciones anteriores.
 */

const MARCA = crypto.randomUUID().slice(0, 8)

type Opciones = {
  aulas: {
    id: string
    nombre: string
    estudiantes: { estudiante_id: string; apellidos: string }[]
  }[]
}

async function aula1A(docente: APIRequestContext) {
  const opciones = (await (
    await docente.get(ruta(`/incidencias/opciones?fecha=${hoyLima()}`))
  ).json()) as Opciones
  const aula = opciones.aulas.find((a) => a.nombre === '1.º A')
  expect(aula, 'el docente de la semilla es tutor de 1.º A').toBeTruthy()
  return aula!
}

test.describe('Incidencias docentes (F10e)', () => {
  test('el docente reporta, el auxiliar asume y resuelve, y el docente ve el resultado', async ({
    browser,
  }) => {
    const observacion = `Salió del aula sin permiso ${MARCA}`
    const resultado = `Se conversó con el estudiante ${MARCA}`

    // Docente: reporta a «Benites Prueba, Luis» para todos los auxiliares.
    const docente = await browser.newPage()
    await ingresar(docente, 'docente')
    await docente
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Incidencias' })
      .click()
    await docente.getByRole('button', { name: 'Reportar incidencia' }).click()
    const formulario = docente.getByRole('dialog', { name: 'Reportar incidencia' })
    await formulario.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º A' })
    await formulario.getByLabel(/Benites Prueba, Luis/).check()
    await formulario.getByLabel('Curso').fill('Matemática')
    await formulario.getByLabel('Observación').fill(observacion)
    await formulario.getByRole('button', { name: 'Enviar reporte' }).click()
    await expect(formulario).toBeHidden()
    await expect(docente.getByText(/^Incidencia enviada/)).toBeVisible()
    const propia = docente.getByRole('listitem').filter({ hasText: observacion })
    await expect(propia).toContainText('Pendiente')

    // Auxiliar: el menú cuenta lo que puede asumir (N-93); asume y resuelve.
    const auxiliar = await browser.newPage()
    await ingresar(auxiliar, 'auxiliar')
    const enlace = auxiliar.getByRole('link', { name: /Incidencias/ })
    await expect(enlace).toContainText('por asumir')
    await enlace.click()
    const recibida = auxiliar.getByRole('listitem').filter({ hasText: observacion })
    await expect(recibida).toContainText('Reporta: Docente')
    await recibida.getByRole('button', { name: 'Asumir' }).click()
    const asumir = auxiliar.getByRole('dialog', { name: 'Asumir la incidencia' })
    await asumir.getByRole('button', { name: 'Asumir' }).click()
    await expect(auxiliar.getByText('Asumiste la incidencia.')).toBeVisible()
    await expect(recibida).toContainText('En atención')

    await recibida.getByRole('link', { name: 'Ver detalle' }).click()
    await auxiliar.getByRole('button', { name: 'Resolver' }).click()
    const resolver = auxiliar.getByRole('dialog', { name: 'Resolver la incidencia' })
    await resolver.getByLabel('Resultado').fill(resultado)
    await resolver.getByRole('button', { name: 'Resolver' }).click()
    await expect(auxiliar.getByText('Incidencia resuelta.')).toBeVisible()
    await expect(auxiliar.getByRole('button', { name: 'Resolver' })).toHaveCount(0)

    // Docente: ve el resultado y el historial; ya no puede editar ni cancelar.
    await docente.reload()
    await propia.getByRole('link', { name: 'Ver detalle' }).click()
    await expect(docente).toHaveURL(/\/incidencias\/[0-9a-f-]{36}$/)
    // La lista también tiene «Resuelta»: se espera a que el detalle reemplace la lista.
    await expect(docente.getByRole('heading', { name: 'Historial' })).toBeVisible()
    await expect(docente.getByText('Resuelta', { exact: true })).toBeVisible()
    await expect(docente.getByText(resultado).first()).toBeVisible()
    await expect(docente.getByText(/asumió la atención\.$/)).toBeVisible()
    await expect(docente.getByRole('button', { name: 'Editar' })).toHaveCount(0)
    await expect(docente.getByRole('button', { name: 'Cancelar incidencia' })).toHaveCount(0)

    await docente.close()
    await auxiliar.close()
  })

  test('avisa de un posible duplicado sin impedir el reporte (N-92)', async ({ page }) => {
    const docente = await apiComo('docente')
    const aula = await aula1A(docente)
    const cruz = aula.estudiantes.find((e) => e.apellidos === 'Cruz Prueba')!
    const previo = await docente.post(ruta('/incidencias'), {
      data: {
        operation_id: nuevoOperationId(),
        aula_id: aula.id,
        estudiantes: [cruz.estudiante_id],
        curso: 'Arte',
        fecha: hoyLima(),
        hora: '00:01',
        observacion: `Caso previo ${MARCA}`,
        para_todos: true,
      },
    })
    expect(previo.status(), await previo.text()).toBe(201)

    await ingresar(page, 'docente')
    await page.goto('/incidencias')
    await page.getByRole('button', { name: 'Reportar incidencia' }).click()
    const formulario = page.getByRole('dialog', { name: 'Reportar incidencia' })
    await formulario.getByLabel('Aula', { exact: true }).selectOption({ label: '1.º A' })
    await formulario.getByLabel(/Cruz Prueba, Mía/).check()
    await expect(formulario.getByText(/Posible duplicado\./)).toBeVisible()
    await formulario.getByLabel('Curso').fill('Arte')
    await formulario.getByLabel('Observación').fill(`Caso repetido ${MARCA}`)
    await formulario.getByRole('button', { name: 'Enviar reporte' }).click()
    await expect(page.getByText(/^Incidencia enviada\. Posible duplicado/)).toBeVisible()
    await expect(
      page.getByRole('listitem').filter({ hasText: `Caso repetido ${MARCA}` }),
    ).toBeVisible()
  })

  test('el auxiliar no reporta incidencias y el docente no pide la vista de todas (RF-INC-05, §5)', async ({
    page,
  }) => {
    const docente = await apiComo('docente')
    const aula = await aula1A(docente)
    const auxiliar = await apiComo('auxiliar')
    const intento = await auxiliar.post(ruta('/incidencias'), {
      data: {
        operation_id: nuevoOperationId(),
        aula_id: aula.id,
        estudiantes: [aula.estudiantes[0]!.estudiante_id],
        curso: 'Arte',
        fecha: hoyLima(),
        hora: '00:01',
        observacion: 'Intento del auxiliar',
        para_todos: true,
      },
    })
    expect(intento.status()).toBe(403)
    // La vista de todas es solo del administrador.
    expect((await docente.get(ruta('/incidencias?vista=TODAS'))).status()).toBe(403)

    await ingresar(page, 'auxiliar')
    await page.goto('/incidencias')
    await expect(page.getByRole('heading', { name: 'Incidencias', level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reportar incidencia' })).toHaveCount(0)
  })
})
