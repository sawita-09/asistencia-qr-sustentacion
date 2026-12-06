import type { APIRequestContext } from '@playwright/test'

import { apiComo, expect, hoyLima, ingresar, nuevoOperationId, ruta, test } from './apoyo'

/**
 * Tareas automáticas (F10d, RF-ASI-14, RF-SAL-07, RF-ORG-09, N-72 a N-83).
 * Se crea un aula de 4.º con sección aleatoria y, solo para ella y hoy, un horario
 * cuyo límite QR y fin de salida son dos minutos después de registrar los ingresos;
 * con 0 minutos de margen, ambas tareas vencen enseguida y los ingresos quedan antes
 * de la hora prevista (si no, serían una duda, N-77). Con el horario de la semilla
 * (límite QR 23:58), las demás aulas no vencen hoy. Las tareas se
 * activan solo durante la prueba y se desactivan al final, aunque falle: pg_cron
 * sigue revisando cada 5 minutos.
 */

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SECCION = Array.from({ length: 3 }, () => LETRAS[Math.floor(Math.random() * 26)]).join('')
const AULA = `4.º ${SECCION}`
const APELLIDO = `Auto ${SECCION[0]}${SECCION.slice(1).toLowerCase()}`

const HORA_LIMA = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Lima',
})

const horaLima = (minutos = 0) => HORA_LIMA.format(new Date(Date.now() + minutos * 60_000))
/** Límite QR y fin de salida del aula de la prueba (hora de Lima). */
let PREVISTA = ''

type Alumno = { id: string; nombre: string }
const alumnos: Record<'dentro' | 'ausente' | 'permanece', Alumno> = {
  dentro: { id: '', nombre: 'Dentro' },
  ausente: { id: '', nombre: 'Ausente' },
  permanece: { id: '', nombre: 'Permanece' },
}
const completo = (a: Alumno) => `${APELLIDO}, ${a.nombre}`
let admin: APIRequestContext
let auxiliar: APIRequestContext

async function post(contexto: APIRequestContext, camino: string, datos: object) {
  const respuesta = await contexto.post(ruta(camino), {
    data: { operation_id: nuevoOperationId(), ...datos },
  })
  expect(respuesta.ok(), await respuesta.text()).toBeTruthy()
  return respuesta.json()
}

async function desactivarTareas() {
  for (const tarea of ['CIERRE_DIARIO', 'SALIDA_AUTOMATICA']) {
    await post(admin, `/tareas-automaticas/${tarea}/configuracion`, {
      activa: false,
      minutos: tarea === 'CIERRE_DIARIO' ? 15 : 30,
      motivo: 'Fin de la prueba E2E',
    })
  }
}

test.describe('Tareas automáticas (F10d)', () => {
  test.beforeAll(async () => {
    admin = await apiComo('admin')
    auxiliar = await apiComo('auxiliar')
    PREVISTA = horaLima(2)
    const anios = (await (await admin.get(ruta('/anios'))).json()) as {
      id: string
      estado: string
    }[]
    const anioId = anios.find((a) => a.estado === 'ACTIVO')!.id
    const aula = (await post(admin, '/aulas', { anio_id: anioId, grado: 4, seccion: SECCION })) as {
      id: string
    }
    await post(admin, '/horarios/excepciones', {
      anio_id: anioId,
      fecha: hoyLima(),
      alcance: 'AULA',
      aula_id: aula.id,
      apertura: '00:00',
      entrada: '00:00',
      tolerancia_minutos: 0,
      limite_qr: PREVISTA,
      salida_regular: '00:02',
      fin_salida: PREVISTA,
      motivo: 'Prueba E2E de tareas automáticas',
    })
    for (const a of Object.values(alumnos)) {
      const registro = (await post(auxiliar, '/estudiantes', {
        apellidos: APELLIDO,
        nombres: a.nombre,
        fecha_nacimiento: '2010-04-01',
        tipo_documento: 'DNI',
        numero_documento: String(95_000_000 + Math.floor(Math.random() * 999_999)),
        aula_id: aula.id,
        fecha_efectiva: hoyLima(),
      })) as { estudiante: { id: string } }
      a.id = registro.estudiante.id
    }
    for (const a of [alumnos.dentro, alumnos.permanece]) {
      await post(auxiliar, '/asistencia/ingresos/manual', {
        estudiante_id: a.id,
        clasificacion: 'PUNTUAL',
      })
    }
    await post(auxiliar, '/movimientos/permanencias', {
      estudiantes: [alumnos.permanece.id],
      desde: hoyLima(),
      hora_limite: '23:59',
      motivo: 'Ensayo',
      autoriza: 'Director',
      responsable: 'Prof. Rivas',
    })
  })

  test.afterAll(async () => {
    await admin?.dispose()
    await auxiliar?.dispose()
  })

  test('se activan, «Ejecutar ahora» cierra el día y marca la salida; se confirma en Pendientes', async ({
    page,
  }) => {
    test.setTimeout(240_000)
    test.skip(PREVISTA < '00:05' || PREVISTA >= '23:50', 'demasiado cerca de la medianoche de Lima')
    try {
      await ingresar(page, 'admin')
      await page.goto('/organizacion/tareas')
      for (const nombre of ['Cierre automático del día', 'Salida automática']) {
        const tarjeta = page.getByRole('region', { name: nombre })
        await expect(tarjeta).toContainText('Desactivada')
        await tarjeta.getByRole('button', { name: 'Cambiar' }).click()
        const dialogo = page.getByRole('dialog', { name: nombre })
        await dialogo.getByLabel('Activa').check()
        await dialogo.getByLabel(/^Minutos/).fill('0')
        await dialogo.getByLabel('Motivo').fill('Prueba E2E')
        await dialogo.getByRole('button', { name: 'Guardar' }).click()
        await expect(tarjeta).toContainText('Activa')
      }
      // El horario de hoy de su aula muestra las horas previstas (margen 0).
      const filaHoy = page.getByRole('row', { name: new RegExp(AULA) })
      await expect(filaHoy.getByRole('cell')).toHaveText([PREVISTA, PREVISTA, PREVISTA, PREVISTA])

      // Se espera a que pase la hora prevista.
      await expect
        .poll(() => horaLima() > PREVISTA, { timeout: 200_000, intervals: [5_000] })
        .toBeTruthy()

      await page.getByRole('button', { name: 'Ejecutar ahora' }).click()
      await page
        .getByRole('dialog', { name: 'Ejecutar ahora' })
        .getByRole('button', { name: 'Ejecutar' })
        .click()
      await expect(page.getByText(/^Revisión hecha: /)).toBeVisible()
      const ejecuciones = page.getByRole('region', { name: 'Últimas ejecuciones' })
      await expect(
        ejecuciones
          .getByRole('listitem')
          .filter({ hasText: `Cierre automático del día · ${AULA}` }),
      ).toContainText('1 falta')
      await expect(
        ejecuciones.getByRole('listitem').filter({ hasText: `Salida automática · ${AULA}` }),
      ).toContainText('1 salida; 1 con permanencia')

      // Relación diaria: F del cierre automático y la salida automática distinguida.
      await page.goto('/asistencia/relacion')
      await page
        .getByRole('group', { name: 'Aula', exact: true })
        .getByRole('button', { name: AULA, exact: true })
        .click()
      const tabla = page.getByRole('table')
      await expect(
        tabla.getByRole('row', { name: new RegExp(completo(alumnos.ausente)) }),
      ).toContainText('Falta')
      await expect(
        tabla.getByRole('row', { name: new RegExp(completo(alumnos.dentro)) }),
      ).toContainText(`automática ${PREVISTA} (sin confirmar)`)
      await expect(
        tabla.getByRole('row', { name: new RegExp(completo(alumnos.permanece)) }),
      ).not.toContainText('automática')

      // Pendientes de salida: se confirma con la hora real (N-78).
      await page.goto('/asistencia/pendientes-salida')
      await page.getByLabel('Grado').selectOption({ label: '4.º' })
      await page.getByLabel('Aula', { exact: true }).selectOption({ label: AULA })
      const fila = page
        .getByRole('region', { name: /^Salida automática sin confirmar/ })
        .getByRole('listitem')
        .filter({ hasText: completo(alumnos.dentro) })
      await expect(fila).toContainText(`programada a las ${PREVISTA}`)
      await fila.getByRole('button', { name: 'Confirmar salida' }).click()
      await page
        .getByRole('dialog', { name: 'Registrar salida' })
        .getByRole('button', { name: 'Registrar salida' })
        .click()
      await expect(page.getByText(`Salida registrada: ${completo(alumnos.dentro)}.`)).toBeVisible()
      await expect(fila).toHaveCount(0)

      // La confirmación conserva ambos hechos.
      const dia = await auxiliar.get(
        ruta(`/asistencia/dia?estudiante_id=${alumnos.dentro.id}&fecha=${hoyLima()}`),
      )
      const tipos = ((await dia.json()) as { hechos: { tipo: string }[] }).hechos.map((h) => h.tipo)
      expect(tipos).toEqual(['INGRESO', 'SALIDA_AUTOMATICA', 'CONFIRMACION_SALIDA'])
    } finally {
      await desactivarTareas()
    }
  })

  test('el auxiliar ve y configura las tareas, pero no «Ejecutar ahora»', async ({ page }) => {
    await ingresar(page, 'auxiliar')
    await page.goto('/organizacion/tareas')
    await expect(page.getByRole('region', { name: 'Cierre automático del día' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cambiar' }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Ejecutar ahora' })).toHaveCount(0)
    const directo = await auxiliar.post(ruta('/tareas-automaticas/ejecutar'), {
      data: { operation_id: nuevoOperationId() },
    })
    expect(directo.status()).toBe(403)
  })
})
