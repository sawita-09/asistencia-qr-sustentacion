import { apiComo, expect, hoyLima, ingresar, nuevoOperationId, ruta, test } from './apoyo'

/**
 * Asistente de consultas (F17, Base §6.17, N-242). Usa el modelo propio, el mismo que en
 * producción (sin servicios externos): se recorre la cadena real con la sesión de cada rol,
 * los nombres tapados, la frase guardada y la pantalla «Asistente IA» del administrador.
 * Los aciertos del modelo se miden aparte (backend/scripts/evaluar_asistente.py).
 */
// Sin cifras: una frase con 8 cifras seguidas se registra sin el texto (RF-ASE-13).
const MARCA = String(Date.now()).replace(/\d/g, (d) => 'bcdfghjklm'[Number(d)]!)
const APELLIDOS = `Asistente Prueba ${MARCA}`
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
      nombres: 'Teodora',
      fecha_nacimiento: '2011-04-09',
      tipo_documento: 'DNI',
      numero_documento: String(96_000_000 + Math.floor(Math.random() * 999_999)),
      aula_id: aulas.find((a) => a.nombre === '2.º A')!.id,
      fecha_efectiva: hoyLima(),
    },
  })
  expect(respuesta.ok(), await respuesta.text()).toBeTruthy()
  estudianteId = ((await respuesta.json()) as { estudiante: { id: string } }).estudiante.id
  await auxiliar.dispose()
})

test('el auxiliar abre la ventanita del asistente y recibe una respuesta del modelo propio', async ({
  page,
}) => {
  await ingresar(page, 'auxiliar')
  // La ventanita flotante, abajo a la derecha, sin salir de la pantalla.
  await page.getByRole('button', { name: 'Abrir el asistente' }).click()
  const ventana = page.getByRole('dialog', { name: 'Asistente' })
  await expect(ventana.getByText(/No escribas DNI/)).toBeVisible()

  await ventana.getByLabel('Tu pregunta').fill(`Se encuentra Teodora ${APELLIDOS} en el colegio?`)
  await ventana.getByRole('button', { name: 'Preguntar', exact: true }).click()

  const conversacion = ventana.getByRole('region', { name: 'Conversación con el asistente' })
  await expect(conversacion.getByRole('button', { name: 'Me sirvió', exact: true })).toBeVisible()
  await expect(conversacion.getByText(/El asistente no está disponible/)).toHaveCount(0)
})

test('desde la ficha, «Preguntar al asistente» abre la ventanita con el estudiante; la conversación sigue al cambiar de pantalla', async ({
  page,
}) => {
  await ingresar(page, 'auxiliar')
  await page.goto(`/estudiantes/${estudianteId}`)
  await expect(page.getByRole('heading', { name: `${APELLIDOS}, Teodora` })).toBeVisible()
  await page.getByRole('button', { name: 'Preguntar al asistente' }).click()

  const ventana = page.getByRole('dialog', { name: 'Asistente' })
  await expect(ventana.getByText(`${APELLIDOS}, Teodora`)).toBeVisible()
  // La conversación sigue al cambiar de pantalla y se borra al cerrar sesión.
  await ventana.getByLabel('Tu pregunta').fill('vino hoy?')
  await ventana.getByRole('button', { name: 'Preguntar', exact: true }).click()
  await expect(ventana.getByRole('button', { name: 'Me sirvió', exact: true })).toBeVisible()
  await page.goto('/estudiantes')
  await page.getByRole('button', { name: 'Abrir el asistente' }).click()
  await expect(page.getByRole('dialog', { name: 'Asistente' }).getByText('vino hoy?')).toBeVisible()
})

test('el docente usa el asistente con su sesión; el backend solo da lo suyo', async () => {
  const docente = await apiComo('docente')
  const respuesta = await docente.post(ruta('/asistente/preguntar'), {
    data: { frase: 'cuantos faltaron hoy' },
  })
  expect(respuesta.ok(), await respuesta.text()).toBeTruthy()
  const cuerpo = (await respuesta.json()) as { tipo: string; uso_id: string | null }
  expect(cuerpo.tipo).toBe('respuesta')
  // El uso quedó registrado: la base lo aceptó con la sesión del docente.
  expect(cuerpo.uso_id).toBeTruthy()
  const frecuentes = (await (await docente.get(ruta('/asistente/frecuentes'))).json()) as string[]
  expect(frecuentes.length).toBe(5)
  await docente.dispose()
})

test('el administrador ve en «Asistente IA» la frase guardada con el nombre del estudiante tapado', async ({
  page,
}) => {
  const auxiliar = await apiComo('auxiliar')
  const respuesta = await auxiliar.post(ruta('/asistente/preguntar'), {
    data: { frase: `cuantas faltas tiene Teodora ${APELLIDOS} este mes` },
  })
  expect(respuesta.ok(), await respuesta.text()).toBeTruthy()
  await auxiliar.dispose()

  await ingresar(page, 'admin')
  await page.goto('/reportes/asistente-ia')
  const preguntas = page.getByRole('region', { name: 'Preguntas registradas' })
  await expect(
    preguntas.getByText(/cuantas faltas tiene \[ESTUDIANTE\] este mes/).first(),
  ).toBeVisible()
  await expect(preguntas.getByText(MARCA)).toHaveCount(0)
})
