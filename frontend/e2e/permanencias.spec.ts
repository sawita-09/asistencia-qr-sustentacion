import type { APIRequestContext, Page } from '@playwright/test'

import {
  apiComo,
  expect,
  hoyLima,
  ingresar,
  nuevoOperationId,
  ruta,
  test,
  ultimoDiaLectivoAnterior,
} from './apoyo'

/**
 * Permanencias autorizadas y pendientes de salida (F10c, RF-SAL-06, RF-SAL-08,
 * N-62 a N-70). Se crea aquí un aula de 5.º con sección aleatoria y, solo para
 * ella y solo hoy, una excepción de horario cuya salida ya pasó (00:02–00:03):
 * el resto de las pruebas conserva el horario de la semilla.
 */

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SECCION = Array.from({ length: 3 }, () => LETRAS[Math.floor(Math.random() * 26)]).join('')
const AULA = `5.º ${SECCION}`
const APELLIDO = `Perma ${SECCION[0]}${SECCION.slice(1).toLowerCase()}`

const HORA_LIMA = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Lima',
})
const horaLima = (minutos = 0) => HORA_LIMA.format(new Date(Date.now() + minutos * 60_000))

type Alumno = { id: string; nombre: string }
let auxiliar: APIRequestContext
let anioId = ''
let aulaId = ''
const alumnos: Record<'uno' | 'dos' | 'tres' | 'vence' | 'ayer', Alumno> = {
  uno: { id: '', nombre: 'Uno' },
  dos: { id: '', nombre: 'Dos' },
  tres: { id: '', nombre: 'Tres' },
  vence: { id: '', nombre: 'Vence' },
  ayer: { id: '', nombre: 'Ayer' },
}
const completo = (a: Alumno) => `${APELLIDO}, ${a.nombre}`

async function post(contexto: APIRequestContext, camino: string, datos: object) {
  const respuesta = await contexto.post(ruta(camino), {
    data: { operation_id: nuevoOperationId(), ...datos },
  })
  expect(respuesta.ok(), await respuesta.text()).toBeTruthy()
  return respuesta.json()
}

async function ingreso(a: Alumno, fecha?: string, hora?: string) {
  await post(auxiliar, '/asistencia/ingresos/manual', {
    estudiante_id: a.id,
    clasificacion: 'PUNTUAL',
    ...(fecha ? { fecha } : {}),
    ...(hora ? { hora_observada: hora } : {}),
  })
}

async function abrirCampana(page: Page) {
  await page.getByRole('button', { name: /^Avisos/ }).click()
}

test.describe('Permanencias y pendientes de salida (F10c)', () => {
  test.beforeAll(async () => {
    auxiliar = await apiComo('auxiliar')
    const admin = await apiComo('admin')
    const anios = (await (await admin.get(ruta('/anios'))).json()) as {
      id: string
      estado: string
    }[]
    anioId = anios.find((a) => a.estado === 'ACTIVO')!.id
    aulaId = (
      (await post(admin, '/aulas', { anio_id: anioId, grado: 5, seccion: SECCION })) as {
        id: string
      }
    ).id
    // Solo esta aula y solo hoy: la salida ya pasó.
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
      motivo: 'Prueba E2E de permanencias',
    })
    // El día pasado, con su propia ventana de salida (no depende del horario general).
    await post(admin, '/horarios/excepciones', {
      anio_id: anioId,
      fecha: ultimoDiaLectivoAnterior(),
      alcance: 'AULA',
      aula_id: aulaId,
      apertura: '07:00',
      entrada: '07:30',
      tolerancia_minutos: 0,
      limite_qr: '08:00',
      salida_regular: '14:00',
      fin_salida: '23:59',
      motivo: 'Prueba E2E de permanencias',
    })
    // N-202: con el día de hoy ya terminado, el ingreso manual de hoy necesita una habilitación.
    await post(admin, '/habilitaciones', {
      operacion: 'INGRESO',
      medio: 'MANUAL',
      alcance: 'AULA',
      aula_id: aulaId,
      hasta: new Date(Date.now() + 60 * 60_000).toISOString(),
      motivo: 'Prueba E2E de permanencias (N-202)',
    })
    await admin.dispose()
    for (const a of Object.values(alumnos)) {
      const dni = String(94_000_000 + Math.floor(Math.random() * 999_999))
      const registro = (await post(auxiliar, '/estudiantes', {
        apellidos: APELLIDO,
        nombres: a.nombre,
        fecha_nacimiento: '2010-04-01',
        tipo_documento: 'DNI',
        numero_documento: dni,
        aula_id: aulaId,
        fecha_efectiva: ultimoDiaLectivoAnterior(),
      })) as { estudiante: { id: string } }
      a.id = registro.estudiante.id
    }
    for (const a of [alumnos.uno, alumnos.dos, alumnos.tres, alumnos.vence]) await ingreso(a)
  })

  test.beforeEach(() => {
    const ahora = horaLima()
    test.skip(ahora < '00:10' || ahora >= '23:50', 'demasiado cerca de la medianoche de Lima')
  })

  test.afterAll(async () => {
    await auxiliar?.dispose()
  })

  test('permanencia grupal: su salida después de hora va sin motivo; la de quien no está, no', async ({
    page,
  }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/movimientos')
    await page.getByRole('tab', { name: 'Permanencias' }).click()
    await page.getByRole('button', { name: 'Nueva permanencia' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Nueva permanencia autorizada' })
    await dialogo.getByLabel('Aula', { exact: true }).selectOption({ label: AULA })
    await dialogo.getByLabel(completo(alumnos.uno)).check()
    await dialogo.getByLabel(completo(alumnos.dos)).check()
    await dialogo.getByLabel('Hora límite').fill('23:59')
    await dialogo.getByLabel('Quién autoriza').fill('Director')
    await dialogo.getByLabel('Responsable de la actividad').fill('Prof. Rivas')
    await dialogo.getByLabel('Actividad', { exact: true }).fill('Ensayo del desfile')
    await dialogo.getByRole('button', { name: 'Registrar permanencia' }).click()
    await expect(
      page.getByText('Permanencia registrada para 2 estudiantes hasta las 23:59.'),
    ).toBeVisible()

    const permanencias = page.getByRole('region', { name: 'Permanencias autorizadas' })
    const tarjeta = permanencias
      .getByRole('listitem')
      .filter({ hasText: 'Ensayo del desfile' })
      .filter({ hasText: completo(alumnos.uno) })
    await expect(tarjeta).toContainText(completo(alumnos.uno))
    await expect(tarjeta).toContainText('Dentro')

    // Registro manual, modo Salida: con permanencia no pide motivo (N-65)…
    await page.goto('/asistencia/manual')
    await page.getByRole('radio', { name: 'Salida' }).click()
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: AULA, exact: true })
      .click()
    await page.getByRole('button', { name: `Salida: ${completo(alumnos.uno)}` }).click()
    await expect(
      page.getByRole('button', { name: `Salida: ${completo(alumnos.uno)}` }),
    ).toHaveCount(0)
    // …y sin permanencia, después del fin de la salida, lo pide.
    await page.getByRole('button', { name: `Salida: ${completo(alumnos.tres)}` }).click()
    await expect(
      page.getByText('Indica el motivo del cambio (entre 3 y 500 caracteres).'),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: `Más opciones: ${completo(alumnos.tres)}` }),
    ).toHaveText('Indicar motivo…')

    // En Movimientos, el estudiante figura como «Salió».
    await page.goto('/asistencia/movimientos')
    await page.getByRole('tab', { name: 'Permanencias' }).click()
    await expect(
      page
        .getByRole('region', { name: 'Permanencias autorizadas' })
        .getByRole('listitem')
        .filter({ hasText: completo(alumnos.uno) })
        .last(),
    ).toContainText('Salió')
  })

  test('permanencia vencida: aparece en Pendientes de salida y en la campana; se registra su salida', async ({
    page,
  }) => {
    test.setTimeout(150_000)
    // Hora límite en el próximo minuto; luego se espera a que pase (N-66).
    const limite = horaLima(1)
    await post(auxiliar, '/movimientos/permanencias', {
      estudiantes: [alumnos.vence.id],
      desde: hoyLima(),
      hora_limite: limite,
      motivo: 'Taller de robótica',
      autoriza: 'Director',
      responsable: 'Prof. Vega',
    })
    await expect
      .poll(() => horaLima() > limite, { timeout: 125_000, intervals: [5_000] })
      .toBeTruthy()

    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/pendientes-salida')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: AULA, exact: true })
      .click()
    const vencidas = page.getByRole('region', { name: /^Permanencia vencida/ })
    const fila = vencidas.getByRole('listitem').filter({ hasText: completo(alumnos.vence) })
    await expect(fila).toContainText('Taller de robótica (Prof. Vega)')
    // Quien no tiene permanencia y no salió también está pendiente, en su grupo.
    await expect(
      page.getByRole('region', { name: /^Sin salida/ }).getByText(completo(alumnos.tres)),
    ).toBeVisible()

    await abrirCampana(page)
    await expect(
      page.getByRole('link', { name: /permanencias? vencidas? sin salida registrada/ }),
    ).toBeVisible()
    await page.keyboard.press('Escape')

    await fila.getByRole('button', { name: 'Registrar salida' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Registrar salida' })
    await dialogo.getByRole('button', { name: 'Registrar salida' }).click()
    await expect(page.getByText(`Salida registrada: ${completo(alumnos.vence)}.`)).toBeVisible()
    await expect(fila).toHaveCount(0)
  })

  test('pendientes de un día pasado: quien ingresó y no salió; se registra con la hora real', async ({
    page,
  }) => {
    const ayer = ultimoDiaLectivoAnterior()
    await ingreso(alumnos.ayer, ayer, '07:30')
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/pendientes-salida')
    await page.getByLabel('Fecha').fill(ayer)
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: AULA, exact: true })
      .click()
    const fila = page
      .getByRole('region', { name: /^Sin salida/ })
      .getByRole('listitem')
      .filter({ hasText: completo(alumnos.ayer) })
    await expect(fila).toContainText('Ingresó 07:30')

    await fila.getByRole('button', { name: 'Registrar salida' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Registrar salida' })
    await dialogo.getByLabel('Hora real de la salida').fill('15:00')
    await dialogo.getByRole('button', { name: 'Registrar salida' }).click()
    await expect(page.getByText(`Salida registrada: ${completo(alumnos.ayer)}.`)).toBeVisible()
    await expect(fila).toHaveCount(0)
  })
})
