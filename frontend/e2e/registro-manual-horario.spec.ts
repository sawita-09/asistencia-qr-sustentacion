import type { APIRequestContext } from '@playwright/test'

import { apiComo, expect, hoyLima, ingresar, nuevoOperationId, ruta, test } from './apoyo'

/**
 * Ingreso manual dentro del horario del día (F16a, N-202, W1). Se crea un aula de 3.º con
 * sección aleatoria y, solo para ella y hoy, un horario que terminó a las 00:03: el ingreso
 * manual de hoy se rechaza con la franja en el mensaje y una habilitación de ingreso manual lo
 * permite (al final se anula). La excepción no se puede borrar después: el ingreso la guarda.
 * El aula queda vencida hoy, pero la prueba de tareas automáticas solo mira la suya. Requiere
 * que en Lima sean al menos las 00:03.
 */

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SECCION = Array.from({ length: 3 }, () => LETRAS[Math.floor(Math.random() * 26)]).join('')
const AULA = `3.º ${SECCION}`
const APELLIDO = `Horario ${SECCION[0]}${SECCION.slice(1).toLowerCase()}`
const ESTUDIANTE = `${APELLIDO}, Uno`

let admin: APIRequestContext
let auxiliar: APIRequestContext
let aulaId = ''
let habilitacionId = ''

async function post(contexto: APIRequestContext, camino: string, datos: object) {
  const respuesta = await contexto.post(ruta(camino), {
    data: { operation_id: nuevoOperationId(), ...datos },
  })
  expect(respuesta.ok(), await respuesta.text()).toBeTruthy()
  return respuesta.json()
}

test.describe('Ingreso manual dentro del horario (F16a)', () => {
  test.beforeAll(async () => {
    admin = await apiComo('admin')
    auxiliar = await apiComo('auxiliar')
    const anios = (await (await admin.get(ruta('/anios'))).json()) as {
      id: string
      estado: string
    }[]
    const anioId = anios.find((a) => a.estado === 'ACTIVO')!.id
    aulaId = (
      (await post(admin, '/aulas', { anio_id: anioId, grado: 3, seccion: SECCION })) as {
        id: string
      }
    ).id
    await post(admin, '/horarios/excepciones', {
      anio_id: anioId,
      fecha: hoyLima(),
      alcance: 'AULA',
      aula_id: aulaId,
      apertura: '00:00',
      entrada: '00:00',
      tolerancia_minutos: 0,
      limite_qr: '00:01',
      salida_regular: '00:02',
      fin_salida: '00:03',
      motivo: 'Prueba E2E: el día ya terminó',
    })
    await post(auxiliar, '/estudiantes', {
      apellidos: APELLIDO,
      nombres: 'Uno',
      fecha_nacimiento: '2010-04-01',
      tipo_documento: 'DNI',
      numero_documento: String(96_000_000 + Math.floor(Math.random() * 999_999)),
      aula_id: aulaId,
      fecha_efectiva: hoyLima(),
    })
  })

  test.afterAll(async () => {
    if (habilitacionId) {
      await post(admin, `/habilitaciones/${habilitacionId}/anular`, {
        motivo: 'Fin de la prueba E2E',
      })
    }
    await admin?.dispose()
    await auxiliar?.dispose()
  })

  test('fuera de la franja de hoy se rechaza; con una habilitación de ingreso manual se acepta', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/manual')
    // La franja del horario general (semilla: 00:00 a 23:59).
    await expect(page.getByRole('note', { name: 'Horario del ingreso manual' })).toContainText(
      'El ingreso manual de hoy se registra de 00:00 a 23:59',
    )

    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: AULA, exact: true })
      .click()
    const lista = page.getByRole('region', { name: AULA })
    await lista.getByRole('button', { name: `Puntual: ${ESTUDIANTE}` }).click()
    await expect(lista.getByRole('alert')).toContainText(
      'El ingreso manual de hoy se registra entre las 00:00 y las 00:03',
    )

    // El administrador habilita el ingreso manual de esa aula por una hora.
    habilitacionId = (
      (await post(admin, '/habilitaciones', {
        operacion: 'INGRESO',
        medio: 'MANUAL',
        alcance: 'AULA',
        aula_id: aulaId,
        hasta: new Date(Date.now() + 60 * 60_000).toISOString(),
        motivo: 'Prueba E2E: actividad de la tarde',
      })) as { id: string }
    ).id

    await lista.getByRole('button', { name: `Puntual: ${ESTUDIANTE}` }).click()
    await expect(page.getByText(new RegExp(`${ESTUDIANTE} · .*Puntual`))).toBeVisible()
    await expect(lista.getByRole('button', { name: `Puntual: ${ESTUDIANTE}` })).toHaveCount(0)
  })
})
