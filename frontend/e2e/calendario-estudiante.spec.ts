import { apiComo, expect, hoyLima, ingresar, nuevoOperationId, ruta, test } from './apoyo'

/**
 * Calendario de asistencia en la ficha del estudiante (N-230, RF-REP-09). Se registra un
 * estudiante propio; lo que se ve de cada día depende de la fecha en que corre la prueba, así
 * que solo se comprueba que el calendario del mes actual aparece con el día de hoy elegido.
 */
const APELLIDOS = `Calendario E2E ${Date.now()}`
let estudianteId = ''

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
  const respuesta = await auxiliar.post(ruta('/estudiantes'), {
    data: {
      operation_id: nuevoOperationId(),
      apellidos: APELLIDOS,
      nombres: 'Elena',
      fecha_nacimiento: '2012-07-08',
      tipo_documento: 'DNI',
      numero_documento: String(95_000_000 + Math.floor(Math.random() * 999_999)),
      aula_id: aulas.find((a) => a.nombre === '2.º A')!.id,
      fecha_efectiva: hoyLima(),
    },
  })
  expect(respuesta.ok(), await respuesta.text()).toBeTruthy()
  estudianteId = ((await respuesta.json()) as { estudiante: { id: string } }).estudiante.id
  await auxiliar.dispose()
})

test('el auxiliar ve el calendario del mes en la ficha y el detalle de hoy', async ({ page }) => {
  await ingresar(page, 'auxiliar')
  await page.goto(`/estudiantes/${estudianteId}`)
  await expect(page.getByRole('heading', { name: `${APELLIDOS}, Elena` })).toBeVisible()

  const calendario = page.getByRole('region', { name: 'Calendario de asistencia' })
  await expect(calendario.getByRole('grid', { name: /Asistencia de/ })).toBeVisible()
  const celdas = calendario.getByRole('gridcell')
  expect(await celdas.count()).toBeGreaterThanOrEqual(28)
  // Antes de su fecha efectiva (hoy) no tenía aula: esos días salen «Sin aula vigente».
  if (Number(hoyLima().slice(8)) > 1) {
    await expect(
      calendario.getByRole('gridcell', { name: /Sin aula vigente/ }).first(),
    ).toBeVisible()
  }
  await expect(
    calendario.getByRole('region', { name: 'Detalle del día' }).getByText('Hoy'),
  ).toBeVisible()
})
