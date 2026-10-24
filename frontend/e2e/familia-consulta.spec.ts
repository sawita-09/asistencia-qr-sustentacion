import type { APIRequestContext } from '@playwright/test'

import {
  activarFamilia,
  apiComo,
  expect,
  hoyLima,
  nuevoOperationId,
  registrarFamilia,
  ruta,
  test,
} from './apoyo'

/**
 * Consulta de la familia (F11c, RF-APO-05, N-133 a N-144). Cada ejecución crea su propia
 * aula de 4.º y su estudiante, para no depender de lo que otras pruebas hagan con la
 * semilla. El auxiliar registra el ingreso y una salida temporal con un motivo que la
 * familia nunca debe ver.
 */

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SECCION = Array.from({ length: 3 }, () => LETRAS[Math.floor(Math.random() * 26)]).join('')
const MARCA = Date.now()
const APELLIDOS = `Consulta${MARCA}`
const MOTIVO_INTERNO = `Motivo interno ${MARCA}`

let auxiliar: APIRequestContext
let estudianteId = ''
let dni = ''

async function post(contexto: APIRequestContext, camino: string, datos: object) {
  const respuesta = await contexto.post(ruta(camino), {
    data: { operation_id: nuevoOperationId(), ...datos },
  })
  expect(respuesta.ok(), await respuesta.text()).toBeTruthy()
  return respuesta.json()
}

test.describe('Consulta de la familia (F11c)', () => {
  test.beforeAll(async () => {
    const admin = await apiComo('admin')
    auxiliar = await apiComo('auxiliar')
    const anios = (await (await admin.get(ruta('/anios'))).json()) as {
      id: string
      estado: string
    }[]
    const anioId = anios.find((a) => a.estado === 'ACTIVO')!.id
    const aula = (await post(admin, '/aulas', { anio_id: anioId, grado: 4, seccion: SECCION })) as {
      id: string
    }
    await admin.dispose()
    dni = String(95_000_000 + Math.floor(Math.random() * 999_999))
    const registro = (await post(auxiliar, '/estudiantes', {
      apellidos: APELLIDOS,
      nombres: 'Lucía',
      fecha_nacimiento: '2011-07-09',
      tipo_documento: 'DNI',
      numero_documento: dni,
      aula_id: aula.id,
      fecha_efectiva: hoyLima(),
    })) as { estudiante: { id: string } }
    estudianteId = registro.estudiante.id
  })

  test.afterAll(async () => {
    await auxiliar?.dispose()
  })

  test('la familia ve el ingreso y la salida de hoy, sin las notas internas, y deja de verlos al revocar', async ({
    page,
  }) => {
    // Registro, activación y aprobación (con el correo ya confirmado, N-132).
    const correo = await registrarFamilia(`Fam${MARCA}`, {
      estudiante: dni,
      fecha_nacimiento: '2011-07-09',
      grado: 4,
      seccion: SECCION,
    })
    await activarFamilia(page, correo)
    const bandeja = (await (
      await auxiliar.get(ruta(`/vinculos?buscar=${encodeURIComponent(APELLIDOS)}`))
    ).json()) as { filas: { id: string }[] }
    const vinculoId = bandeja.filas[0]!.id
    await post(auxiliar, `/vinculos/${vinculoId}/aprobar`, { verificacion: 'PRESENCIAL' })

    // Antes del ingreso: «Aún sin registro» (N-136).
    await page.reload()
    const hijos = page.getByRole('list', { name: 'Mis hijos' })
    await expect(hijos).toContainText(`${APELLIDOS}, Lucía`)
    await expect(hijos).toContainText('Aún sin registro')

    // El auxiliar registra el ingreso y una salida temporal con un motivo interno. Con la hora
    // actual (la del servidor): una hora fija como 07:30 sería «futura» si la prueba corre de
    // madrugada en Lima.
    // El ingreso manual sin hora se guarda sin hora: se indica la hora actual de Lima.
    const horaIngreso = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Lima',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date())
    await post(auxiliar, '/asistencia/ingresos/manual', {
      estudiante_id: estudianteId,
      clasificacion: 'PUNTUAL',
      hora_observada: horaIngreso,
    })
    const salida = (await post(auxiliar, '/movimientos/salidas-temporales', {
      estudiante_id: estudianteId,
      motivo: MOTIVO_INTERNO,
      autoriza: 'Directora E2E',
      hora_prevista_retorno: '23:59',
    })) as { hecho: { hora_observada: string } }
    const horaSalida = salida.hecho.hora_observada.slice(0, 5)

    await page.reload()
    await expect(hijos).toContainText(`Llegó ${horaIngreso} · Puntual`)
    await hijos.getByRole('link').click()
    await expect(page.getByRole('heading', { name: `${APELLIDOS}, Lucía` })).toBeVisible()
    const detalle = page.getByRole('region', { name: 'Detalle del día' })
    await expect(detalle).toContainText(`Llegó ${horaIngreso} · Puntual`)
    await expect(detalle.getByRole('list', { name: 'Movimientos' })).toContainText(
      `Salida temporal: ${horaSalida}`,
    )
    // N-133: ni el motivo, ni quién autorizó, ni quién registró.
    await expect(page.locator('body')).not.toContainText(MOTIVO_INTERNO)
    await expect(page.locator('body')).not.toContainText('Directora E2E')
    await expect(page.getByRole('region', { name: /hasta hoy/ })).toContainText('Asistencia: 100 %')
    const url = page.url()

    // Revocar corta el acceso en la siguiente consulta (invariante 9).
    await post(auxiliar, `/vinculos/${vinculoId}/revocar`, { motivo: 'Prueba E2E de revocación' })
    await page.goto(url)
    await expect(page.getByText('El estudiante no existe.')).toBeVisible()
    await page.goto('/familia')
    await expect(page.getByRole('list', { name: 'Mis hijos' })).toHaveCount(0)
  })

  test('la familia no ve a un estudiante que no es suyo', async ({ page }) => {
    const correo = await registrarFamilia(`Ajena${MARCA}`, {
      estudiante: '90000004',
      fecha_nacimiento: '2012-05-01',
      grado: 1,
      seccion: 'B',
    })
    await activarFamilia(page, correo)
    await page.goto(`/familia/estudiantes/${estudianteId}`)
    await expect(page.getByText('El estudiante no existe.')).toBeVisible()
    await expect(page.locator('body')).not.toContainText(APELLIDOS)
  })
})
