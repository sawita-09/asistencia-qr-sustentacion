import type { APIRequestContext, Page } from '@playwright/test'

import { apiComo, expect, hoyLima, ingresar, nuevoOperationId, ruta, test } from './apoyo'

/**
 * Movimientos (F10b, RF-SAL-01 a 05, N-47 a N-58). Los estudiantes se crean aquí, en
 * 2.º A (un aula de la semilla sin estudiantes), con apellido y DNI aleatorios: los
 * recorridos no dependen de los demás archivos ni de una ejecución anterior.
 */

type Alumno = { id: string; dni: string; nombre: string }

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const etiqueta = Array.from({ length: 5 }, () => LETRAS[Math.floor(Math.random() * 26)]).join('')
const APELLIDO = `Movil ${etiqueta[0]}${etiqueta.slice(1).toLowerCase()}`

const HORA_LIMA = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Lima',
})

/** Hora de Lima (HH:MM) desplazada en minutos respecto de ahora. */
function horaLima(minutos = 0): string {
  return HORA_LIMA.format(new Date(Date.now() + minutos * 60_000))
}

let auxiliar: APIRequestContext
let aulaId = ''
const alumnos: Record<'retorno' | 'conversion' | 'reingreso' | 'bloqueo', Alumno> = {
  retorno: { id: '', dni: '', nombre: 'Uno' },
  conversion: { id: '', dni: '', nombre: 'Dos' },
  reingreso: { id: '', dni: '', nombre: 'Tres' },
  bloqueo: { id: '', dni: '', nombre: 'Cuatro' },
}

async function registrarConIngreso(alumno: Alumno) {
  alumno.dni = String(93_000_000 + Math.floor(Math.random() * 999_999))
  const registro = await auxiliar.post(ruta('/estudiantes'), {
    data: {
      operation_id: nuevoOperationId(),
      apellidos: APELLIDO,
      nombres: alumno.nombre,
      fecha_nacimiento: '2011-04-01',
      tipo_documento: 'DNI',
      numero_documento: alumno.dni,
      aula_id: aulaId,
      fecha_efectiva: hoyLima(),
    },
  })
  expect(registro.ok(), await registro.text()).toBeTruthy()
  alumno.id = ((await registro.json()) as { estudiante: { id: string } }).estudiante.id
  const ingreso = await auxiliar.post(ruta('/asistencia/ingresos/manual'), {
    data: { operation_id: nuevoOperationId(), estudiante_id: alumno.id, clasificacion: 'PUNTUAL' },
  })
  expect(ingreso.ok(), await ingreso.text()).toBeTruthy()
}

/** Elige al estudiante por su DNI en «Registrar un movimiento». */
async function elegir(page: Page, alumno: Alumno) {
  await page.getByLabel('Estudiante', { exact: true }).fill(alumno.dni)
  await page.getByRole('button', { name: new RegExp(`${APELLIDO}, ${alumno.nombre}`) }).click()
  await expect(
    page.getByText(`${APELLIDO}, ${alumno.nombre}`, { exact: false }).first(),
  ).toBeVisible()
}

/** Llena un diálogo de salida o reingreso con motivo y quién autoriza. */
async function autorizar(dialogo: ReturnType<Page['getByRole']>, motivo: string, autoriza: string) {
  await dialogo.getByLabel('Quién autoriza').fill(autoriza)
  await dialogo.getByLabel('Motivo').fill(motivo)
}

test.describe('Movimientos: salidas, retornos y reingresos (F10b)', () => {
  test.beforeAll(async () => {
    auxiliar = await apiComo('auxiliar')
    const anios = (await (await auxiliar.get(ruta('/anios'))).json()) as {
      id: string
      estado: string
    }[]
    const activo = anios.find((a) => a.estado === 'ACTIVO')!
    const aulas = (await (await auxiliar.get(ruta(`/anios/${activo.id}/aulas`))).json()) as {
      id: string
      grado: number
      seccion: string
    }[]
    aulaId = aulas.find((a) => a.grado === 2 && a.seccion === 'A')!.id
    for (const alumno of Object.values(alumnos)) await registrarConIngreso(alumno)
  })

  test.beforeEach(() => {
    // Las salidas autorizadas solo se admiten antes de la hora de salida de la semilla (23:58).
    const ahora = horaLima()
    test.skip(ahora < '00:05' || ahora >= '23:50', 'demasiado cerca de la medianoche de Lima')
  })

  test.afterAll(async () => {
    await auxiliar?.dispose()
  })

  test('salida temporal vencida: «Fuera ahora» y la campana la avisan; el retorno guarda el retraso', async ({
    page,
  }) => {
    const alumno = alumnos.retorno
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/movimientos')
    await elegir(page, alumno)
    await expect(page.getByText('Dentro', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Salida temporal' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Salida temporal' })
    await autorizar(dialogo, 'Cita médica', 'Subdirectora')
    await dialogo.getByLabel('Hora real de la salida').fill(horaLima(-3))
    await dialogo.getByLabel('Hora prevista de retorno').fill(horaLima(-2))
    await dialogo.getByRole('button', { name: 'Registrar salida temporal' }).click()
    await expect(page.getByText('Salida temporal registrada.')).toBeVisible()
    await expect(page.getByText('Fuera (salida temporal)', { exact: true })).toBeVisible()

    const fila = page
      .getByRole('region', { name: 'Fuera ahora' })
      .getByRole('listitem')
      .filter({ hasText: `${APELLIDO}, ${alumno.nombre}` })
    await expect(fila).toContainText(/Retraso de \d+ min/)
    await expect(fila).toContainText('autorizó Subdirectora')

    // La campana avisa a quien no volvió a la hora prevista (N-52).
    await page.getByRole('button', { name: /^Avisos/ }).click()
    await expect(
      page.getByRole('link', { name: /no volvi(ó|eron) a la hora prevista/ }),
    ).toBeVisible()
    await page.keyboard.press('Escape')

    await fila.getByRole('button', { name: 'Registrar retorno' }).click()
    const retorno = page.getByRole('dialog', { name: 'Registrar retorno' })
    await expect(retorno.getByLabel('Motivo')).toHaveCount(0)
    await retorno.getByRole('button', { name: 'Registrar retorno' }).click()
    await expect(page.getByText(/Retorno registrado con \d+ min de retraso\./)).toBeVisible()
    await expect(fila).toHaveCount(0)
    await expect(page.getByText(/\d+ min de retraso$/).first()).toBeVisible()
    await expect(page.getByText('Dentro', { exact: true })).toBeVisible()
  })

  test('una salida temporal sin retorno se convierte en definitiva y conserva el original', async ({
    page,
  }) => {
    const alumno = alumnos.conversion
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/movimientos')
    await elegir(page, alumno)
    await page.getByRole('button', { name: 'Salida temporal' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Salida temporal' })
    await autorizar(dialogo, 'Trámite en la UGEL', 'Director')
    await dialogo.getByLabel('Hora prevista de retorno').fill('23:57')
    await dialogo.getByRole('button', { name: 'Registrar salida temporal' }).click()
    await expect(page.getByText('Salida temporal registrada.')).toBeVisible()

    const fila = page
      .getByRole('region', { name: 'Fuera ahora' })
      .getByRole('listitem')
      .filter({ hasText: `${APELLIDO}, ${alumno.nombre}` })
    await fila.getByRole('button', { name: 'No volverá' }).click()
    const conversion = page.getByRole('dialog', { name: 'Convertir en salida definitiva' })
    await conversion.getByLabel('Quién autoriza').fill('Director')
    await conversion.getByLabel('Motivo').fill('Se queda con su madre')
    await conversion.getByRole('button', { name: 'Convertir' }).click()
    await expect(page.getByText('La salida quedó como definitiva (anticipada).')).toBeVisible()
    await expect(fila).toHaveCount(0)

    // El día del estudiante muestra ambos registros: la temporal original y la anticipada.
    await expect(page.getByText('Salió', { exact: true })).toBeVisible()
    await expect(page.getByText(/^Salida temporal · /)).toBeVisible()
    await expect(page.getByText(/^Salida anticipada · /)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reingreso' })).toBeVisible()
  })

  test('salida anticipada y reingreso excepcional: sin segundo ingreso y con nuevo ciclo', async ({
    page,
  }) => {
    const alumno = alumnos.reingreso
    await ingresar(page, 'auxiliar')
    await page.goto('/asistencia/movimientos')
    await elegir(page, alumno)

    await page.getByRole('button', { name: 'Salida anticipada' }).click()
    const salida = page.getByRole('dialog', { name: 'Salida anticipada' })
    // Sin «quién autoriza» no se envía (N-48).
    await salida.getByLabel('Motivo').fill('Malestar')
    await salida.getByRole('button', { name: 'Registrar salida anticipada' }).click()
    await expect(salida.getByText('Indica quién autoriza (al menos 3 caracteres).')).toBeVisible()
    await salida.getByLabel('Quién autoriza').fill('Madre, con DNI')
    await salida.getByRole('button', { name: 'Registrar salida anticipada' }).click()
    await expect(page.getByText('Salida anticipada registrada.')).toBeVisible()
    await expect(page.getByText('Salió', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Reingreso' }).click()
    const reingreso = page.getByRole('dialog', { name: 'Reingreso excepcional' })
    await autorizar(reingreso, 'Vuelve para rendir el examen', 'Coordinadora')
    await reingreso.getByRole('button', { name: 'Registrar reingreso' }).click()
    await expect(page.getByText('Reingreso registrado.')).toBeVisible()
    await expect(page.getByText('Dentro', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Salida temporal' })).toBeVisible()

    // RF-SAL-05: un solo ingreso en el día y la clasificación no cambia.
    const dia = await auxiliar.get(
      ruta(`/asistencia/dia?estudiante_id=${alumno.id}&fecha=${hoyLima()}`),
    )
    const cuerpo = (await dia.json()) as {
      hechos: { tipo: string; anulado_en: string | null }[]
      estado: { clasificacion_final: string }
    }
    expect(cuerpo.hechos.filter((h) => h.tipo === 'INGRESO')).toHaveLength(1)
    expect(cuerpo.hechos.map((h) => h.tipo)).toEqual(['INGRESO', 'SALIDA_ANTICIPADA', 'REINGRESO'])
    expect(cuerpo.estado.clasificacion_final).toBe('PUNTUAL')
  })

  test('un bloqueo RETORNO del aula rechaza el retorno con el motivo de la administración', async ({
    page,
  }) => {
    const alumno = alumnos.bloqueo
    const admin = await apiComo('admin')
    let bloqueoId = ''
    try {
      await ingresar(page, 'auxiliar')
      await page.goto('/asistencia/movimientos')
      await elegir(page, alumno)
      await page.getByRole('button', { name: 'Salida temporal' }).click()
      const dialogo = page.getByRole('dialog', { name: 'Salida temporal' })
      await autorizar(dialogo, 'Cita médica', 'Subdirectora')
      await dialogo.getByLabel('Hora prevista de retorno').fill('23:57')
      await dialogo.getByRole('button', { name: 'Registrar salida temporal' }).click()
      await expect(page.getByText('Salida temporal registrada.')).toBeVisible()

      const bloqueo = await admin.post(ruta('/bloqueos'), {
        data: {
          operation_id: nuevoOperationId(),
          operacion: 'RETORNO',
          medio: 'AMBOS',
          alcance: 'AULA',
          aula_id: aulaId,
          motivo: 'Simulacro de evacuación',
        },
      })
      expect(bloqueo.ok(), await bloqueo.text()).toBeTruthy()
      bloqueoId = ((await bloqueo.json()) as { id: string }).id

      await page
        .getByRole('region', { name: 'Registrar un movimiento' })
        .getByRole('button', { name: 'Registrar retorno' })
        .click()
      const retorno = page.getByRole('dialog', { name: 'Registrar retorno' })
      await retorno.getByRole('button', { name: 'Registrar retorno' }).click()
      await expect(retorno).toContainText(
        'Operación bloqueada por la administración: Simulacro de evacuación',
      )
      await retorno.getByRole('button', { name: 'Cancelar' }).click()
      await expect(page.getByText('Fuera (salida temporal)', { exact: true })).toBeVisible()
    } finally {
      if (bloqueoId) {
        const fin = await admin.post(ruta(`/bloqueos/${bloqueoId}/terminar`), {
          data: { operation_id: nuevoOperationId(), motivo: 'Fin del simulacro' },
        })
        expect(fin.ok(), await fin.text()).toBeTruthy()
      }
      await admin.dispose()
    }
  })
})
