import { request, type Page } from '@playwright/test'

import { cerrarSesion, ENTORNO, expect, ingresar, ruta, test } from './apoyo'

/**
 * Arranque sin red (F12b-2, N-198 a N-201, ADR-16): el service worker guarda solo el armazón de
 * la compilación; con la red cortada el escáner abre al recargar con la última cuenta conocida,
 * las demás pantallas piden conexión, y al volver la red la sesión se confirma y la cola se
 * envía. Usa el carnet de Lucía (2.º A), propio de esta prueba.
 */
const AVISO_SIN_CONEXION = /Sin conexión: solo funciona el escáner/

/**
 * Espera a que el service worker controle la página con el armazón ya guardado (se activa después
 * de guardarlo). `waitForFunction` no espera funciones asíncronas: una promesa cuenta como cierta.
 */
async function esperarArmazon(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        if (!navigator.serviceWorker.controller) return false
        return (await caches.keys()).some((nombre) => nombre.startsWith('armazon-'))
      }),
    )
    .toBe(true)
}

/**
 * Abre el escáner con red y espera el armazón. El escáner a la vista indica que el servidor ya
 * confirmó la cuenta: si no, esa respuesta pisaría lo que la prueba cambie en el equipo.
 */
async function abrirEscaner(page: Page) {
  await page.goto('/asistencia/escaner')
  await expect(page.getByRole('heading', { name: 'Escáner' })).toBeVisible()
  await esperarArmazon(page)
}

async function leerConLector(page: Page, token: string) {
  await page.getByRole('heading', { name: 'Escáner' }).click()
  await page.keyboard.type(token, { delay: 5 })
  await page.keyboard.press('Enter')
}

const claveDeAuth = () =>
  Object.keys(localStorage).find((k) => k.startsWith('sb-') && k.endsWith('-auth-token'))

test.describe('Arranque sin red (F12b-2)', () => {
  test('sin red el escáner abre al recargar, lee, y al volver la red envía la lectura', async ({
    page,
    context,
  }) => {
    await ingresar(page, 'auxiliar')
    await abrirEscaner(page)

    // Solo el armazón: ni la API ni datos, ni las capturas de la ayuda (N-198).
    const guardadas = await page.evaluate(async () => {
      const rutas: string[] = []
      for (const nombre of await caches.keys()) {
        for (const pedido of await (await caches.open(nombre)).keys()) {
          rutas.push(new URL(pedido.url).pathname)
        }
      }
      return rutas
    })
    expect(guardadas).toContain('/')
    expect(guardadas.some((r) => r.startsWith('/assets/EscanerPage-'))).toBe(true)
    const permitidas =
      /^\/($|assets\/[^/]+\.(js|css)$|iconos\/[^/]+\.png$|images\/logo-alfonso-ugarte\.png$|manifest\.webmanifest$)/
    expect(guardadas.filter((r) => !permitidas.test(r))).toEqual([])

    await context.setOffline(true)
    await page.reload()
    await expect(page.getByText(AVISO_SIN_CONEXION)).toBeVisible()
    await page.getByRole('button', { name: 'Ingreso' }).click()
    await leerConLector(page, ENTORNO.tokenQr5)
    await expect(page.getByRole('article').first()).toContainText('Pendiente de enviar')
    const cola = page.getByRole('region', { name: 'Lecturas sin conexión' })
    await expect(cola).toContainText('1 lectura pendiente de enviar')

    // Cualquier otra pantalla pide conexión, desde el menú y al abrirla directamente.
    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Registro manual', exact: true })
      .click()
    await expect(page.getByRole('heading', { name: 'Necesita conexión' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Necesita conexión' })).toBeVisible()
    await page.getByRole('link', { name: 'Ir al escáner' }).click()
    await expect(cola).toContainText('1 lectura pendiente de enviar')

    // Vuelve la red: la sesión se confirma y la cola se envía sola.
    await context.setOffline(false)
    await expect(page.getByText(AVISO_SIN_CONEXION)).toHaveCount(0)
    await expect(cola).toHaveCount(0)
    await page.goto('/asistencia/relacion')
    await page
      .getByRole('group', { name: 'Aula', exact: true })
      .getByRole('button', { name: '2.º A', exact: true })
      .click()
    await expect(page.getByRole('row', { name: /Sinred Prueba, Lucía/ })).toContainText(
      'QR, sin conexión',
    )
  })

  test('pasadas las ocho horas sin actividad en el equipo, sin red no abre el escáner', async ({
    page,
    context,
  }) => {
    await ingresar(page, 'auxiliar')
    await abrirEscaner(page)
    // Como si la última actividad hubiera sido hace 8 horas y 1 minuto (N-200, N-227).
    await page.evaluate(() => {
      const antes = Date.now() - (8 * 60 + 1) * 60_000
      localStorage.setItem('asistencia.ultima_actividad', String(antes))
      const cuenta = JSON.parse(localStorage.getItem('asistencia.cuenta_sin_conexion')!)
      cuenta.sesion_vence_en = new Date(antes).toISOString()
      localStorage.setItem('asistencia.cuenta_sin_conexion', JSON.stringify(cuenta))
    })

    await context.setOffline(true)
    await page.reload()
    await expect(page).toHaveURL(/\/ingresar$/)
    await expect(
      page.getByText('La sesión venció por inactividad. Inicia sesión nuevamente.'),
    ).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Escáner' })).toHaveCount(0)
  })

  test('en un equipo donde nadie ingresó, sin red solo se ve el ingreso', async ({
    page,
    context,
  }) => {
    await page.goto('/ingresar')
    await esperarArmazon(page)
    await context.setOffline(true)
    await page.goto('/asistencia/escaner')
    await expect(page).toHaveURL(/\/ingresar$/)
    await expect(page.getByRole('heading', { name: 'Escáner' })).toHaveCount(0)
  })

  test('cerrar sesión sin red no deja la cuenta abierta al volver la red (RF-ACC-06)', async ({
    page,
    context,
  }) => {
    await ingresar(page, 'auxiliar')
    await abrirEscaner(page)
    // Como pasada una hora: el token de Supabase venció y sin red no se puede renovar.
    const tokenAnterior = await page.evaluate(() => {
      const clave = Object.keys(localStorage).find(
        (k) => k.startsWith('sb-') && k.endsWith('-auth-token'),
      )!
      const sesion = JSON.parse(localStorage.getItem(clave)!)
      sesion.expires_at = Math.floor(Date.now() / 1000) - 60
      localStorage.setItem(clave, JSON.stringify(sesion))
      return sesion.access_token as string
    })

    await context.setOffline(true)
    await page.reload()
    await expect(page.getByText(AVISO_SIN_CONEXION)).toBeVisible()
    await cerrarSesion(page)
    await expect(page).toHaveURL(/\/ingresar$/)
    // Sin red, Supabase no pudo borrar su sesión del equipo.
    expect(await page.evaluate(claveDeAuth)).toBeTruthy()

    // Vuelve la red: al abrir, primero se completa el cierre y no entra nadie.
    await context.setOffline(false)
    await page.goto('/asistencia/escaner')
    await expect(page).toHaveURL(/\/ingresar$/)
    await expect.poll(() => page.evaluate(claveDeAuth)).toBeUndefined()
    const api = await request.newContext({
      extraHTTPHeaders: { Authorization: `Bearer ${tokenAnterior}` },
    })
    expect((await api.get(ruta('/sesion/yo'))).status()).toBe(401)
    await api.dispose()
  })
})
