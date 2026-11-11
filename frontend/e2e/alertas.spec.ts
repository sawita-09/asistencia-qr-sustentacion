import { desplegarMenu, expect, hoyLima, ingresar, test } from './apoyo'

/**
 * Alertas tempranas de asistencia (F14: N-203 a N-207). La semilla deja en 3.º A una historia
 * sintética con patrones conocidos: «Sube» faltó 4 de sus últimos 10 días y «Racha» los 3 últimos;
 * «Estable» asiste siempre. El auxiliar recalcula, lee las cifras, revisa una con nota y descarta
 * otra con motivo; la caja de Inicio y el bloque de la ficha las muestran; el tutor de 1.º A no ve
 * las de 3.º A ni puede actuar.
 */
const SUBE = 'Alerta Prueba, Sube'
const RACHA = 'Alerta Prueba, Racha'

/** Días lectivos (lunes a viernes) desde el 1 de enero hasta ayer, en Lima. */
function diasLectivosDelAnio(): number {
  const [anio, mes, dia] = hoyLima().split('-').map(Number) as [number, number, number]
  let total = 0
  for (
    let d = new Date(Date.UTC(anio, 0, 1));
    d < new Date(Date.UTC(anio, mes - 1, dia));
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    if (d.getUTCDay() >= 1 && d.getUTCDay() <= 5) total += 1
  }
  return total
}

test.describe.serial('Alertas de asistencia (F14)', () => {
  test.skip(
    diasLectivosDelAnio() < 15,
    'El año recién empezó: la semilla no genera la historia de 3.º A.',
  )

  test('el auxiliar recalcula, revisa una alerta con nota y descarta otra con motivo', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await desplegarMenu(page, 'Seguimiento')
    await page
      .getByRole('navigation')
      .getByRole('link', { name: /Alertas de asistencia/ })
      .click()
    await expect(page.getByRole('heading', { name: 'Alertas de asistencia' })).toBeVisible()

    await page.getByRole('button', { name: 'Recalcular ahora' }).click()
    await expect(page.getByText(/Cálculo hecho:/)).toBeVisible()

    const sube = page
      .getByRole('listitem')
      .filter({ hasText: SUBE })
      .filter({ hasText: 'Más faltas de lo habitual' })
    await expect(sube).toContainText('Faltó 4 de sus últimos 10 días evaluables')
    await expect(sube).toContainText('Alta')
    // Los de 1.º de la semilla (mes anterior cerrado sin ingresos) también tienen rachas: se filtra por nombre.
    const racha = page
      .getByRole('listitem')
      .filter({ hasText: RACHA })
      .filter({ hasText: 'Racha de faltas' })
    await expect(racha).toContainText('Lleva 3 días evaluables seguidos con falta sin justificar')
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Alerta Prueba, Estable' }),
    ).toHaveCount(0)

    // Detalle con la tabla de cifras; marcar revisada con nota.
    await sube.getByRole('link', { name: 'Ver detalle' }).click()
    await expect(page.getByRole('heading', { name: 'Más faltas de lo habitual' })).toBeVisible()
    await expect(page.getByRole('table', { name: 'Cifras de la alerta' })).toContainText(
      '4 de 10 (40,0 %)',
    )
    await expect(page.getByText(/Por azar, con su ritmo habitual/)).toBeVisible()
    await page.getByRole('button', { name: 'Marcar revisada' }).click()
    const revisar = page.getByRole('dialog', { name: 'Marcar la alerta como revisada' })
    await revisar.getByLabel('Nota (opcional)').fill('Se citó a la familia E2E')
    await revisar.getByRole('button', { name: 'Marcar revisada' }).click()
    await expect(page.getByText('Alerta marcada como revisada.')).toBeVisible()
    await expect(
      page.getByText(/Revisada el .* por Auxiliar Prueba E2E: Se citó a la familia E2E/),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Marcar revisada' })).toHaveCount(0)

    // Volver a la bandeja y descartar la racha con motivo.
    await page.getByRole('main').getByRole('link', { name: 'Alertas de asistencia' }).click()
    await expect(sube).toHaveCount(0)
    await racha.getByRole('button', { name: 'Descartar' }).click()
    const descartar = page.getByRole('dialog', { name: 'Descartar la alerta' })
    await descartar.getByRole('button', { name: 'Descartar' }).click()
    await expect(descartar.getByText(/Indica el motivo/)).toBeVisible()
    await descartar.getByLabel('Motivo').fill('Ya está justificado E2E')
    await descartar.getByRole('button', { name: 'Descartar' }).click()
    await expect(page.getByText('Alerta descartada.')).toBeVisible()
    await expect(racha).toHaveCount(0)
    await page.getByLabel('Estado', { exact: true }).selectOption('DESCARTADA')
    await expect(
      page.getByRole('listitem').filter({ hasText: RACHA }).filter({ hasText: 'Racha de faltas' }),
    ).toContainText('Ya está justificado E2E')

    // La ficha del estudiante muestra sus alertas abiertas (a Racha le queda la de faltas).
    await page.getByRole('link', { name: RACHA }).first().click()
    await expect(page.getByRole('heading', { name: RACHA })).toBeVisible()
    const bloque = page.getByRole('region', { name: 'Alertas de asistencia' })
    await expect(bloque).toContainText('Más faltas de lo habitual')
    await expect(bloque.getByRole('link', { name: 'Ver todas sus alertas' })).toBeVisible()

    // Inicio: la caja de alertas abiertas lleva a la bandeja.
    await page.goto('/')
    const caja = page.getByRole('main').getByRole('link', { name: /Alertas de asistencia/ })
    await expect(caja).toContainText(/[1-9]/)
    await caja.click()
    await expect(page.getByRole('heading', { name: 'Alertas de asistencia' })).toBeVisible()
    // El contador del menú se actualiza al cambiar de pantalla, como los demás (N-180).
    await expect(
      page.getByRole('navigation').getByRole('link', { name: /Alertas de asistencia/ }),
    ).toContainText(/[1-9]/)
  })

  test('el tutor de 1.º A no ve las alertas de 3.º A ni puede actuar', async ({ page }) => {
    await ingresar(page, 'docente')
    await page.goto('/asistencia/alertas')
    await expect(page.getByRole('heading', { name: 'Alertas de asistencia' })).toBeVisible()
    await page.getByLabel('Estado', { exact: true }).selectOption('TODAS')
    await expect(page.getByRole('listitem').filter({ hasText: 'Alerta Prueba' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Recalcular ahora' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Marcar revisada' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Desactivar las alertas' })).toHaveCount(0)
  })
})
