/**
 * Apoyo común de las pruebas de punta a punta (Playwright) contra la pila
 * efímera de supabase/e2e/entorno_e2e.sh. Cuentas y datos FICTICIOS.
 */
import { test as base, expect, request, type APIRequestContext, type Page } from '@playwright/test'

/**
 * `test` de todas las pruebas: además, cada página registra las violaciones de la CSP
 * (Base §11.2, D03) y la prueba falla si hubo alguna. Así todos los flujos corren con la
 * política activa que sirve `vite preview` (las mismas cabeceras que el sitio publicado).
 */
/** Marca los recorridos guiados como vistos antes de cargar la aplicación (N-188). */
function marcarRecorridosVistos() {
  for (const id of ['ADMIN', 'AUXILIAR', 'DOCENTE', 'FAMILIA']) {
    localStorage.setItem(`ayuda-recorrido-${id}`, '1')
  }
}

export const test = base.extend<{
  sinViolacionesCsp: void
  conRecorrido: boolean
  sinRecorrido: void
}>({
  /** Solo las pruebas del recorrido guiado lo dejan aparecer (N-188). */
  conRecorrido: [false, { option: true }],
  sinRecorrido: [
    async ({ page, browser, conRecorrido }, usar) => {
      if (conRecorrido) {
        await usar()
        return
      }
      await page.addInitScript(marcarRecorridosVistos)
      // Las pruebas con dos personas abren páginas con `browser.newPage()`: también sin recorrido.
      const original = browser.newPage.bind(browser)
      browser.newPage = async (opciones) => {
        const nueva = await original(opciones)
        await nueva.addInitScript(marcarRecorridosVistos)
        return nueva
      }
      try {
        await usar()
      } finally {
        browser.newPage = original
      }
    },
    { auto: true },
  ],
  sinViolacionesCsp: [
    async ({ page }, usar) => {
      const violaciones: string[] = []
      page.on('console', (mensaje) => {
        if (mensaje.type() === 'error' && /Content Security Policy/i.test(mensaje.text())) {
          violaciones.push(mensaje.text())
        }
      })
      await usar()
      expect(violaciones, 'la página no debe violar la CSP').toEqual([])
    },
    { auto: true },
  ],
})
export { expect }

export const CUENTAS = {
  admin: { correo: 'admin@e2e.local', contrasena: 'AdminE2E2026', nombres: 'Directora' },
  auxiliar: { correo: 'auxiliar@e2e.local', contrasena: 'AuxiliarE2E2026', nombres: 'Auxiliar' },
  docente: { correo: 'docente@e2e.local', contrasena: 'DocenteE2E2026', nombres: 'Docente' },
  // Usuario de Auth sin cuenta en el sistema (no entra a la aplicación).
  sinCuenta: { correo: 'sincuenta@e2e.local', contrasena: 'SinCuentaE2E2026', nombres: '' },
} as const

export type Rol = keyof typeof CUENTAS

function variable(nombre: string): string {
  const valor = process.env[nombre]
  if (!valor) throw new Error(`Falta ${nombre}: levanta la pila con supabase/e2e/entorno_e2e.sh`)
  return valor
}

export const ENTORNO = {
  get api() {
    return variable('E2E_API_URL')
  },
  get supabase() {
    return variable('E2E_SUPABASE_URL')
  },
  get clavePublica() {
    return variable('E2E_SUPABASE_PUBLISHABLE_KEY')
  },
  get correo() {
    return variable('E2E_CORREO_URL')
  },
  get tokenQr() {
    return variable('E2E_TOKEN_QR')
  },
  get tokenQr2() {
    return variable('E2E_TOKEN_QR_2')
  },
  /** Sofía y Tomás (2.º A): carnets solo para el escáner sin conexión (F12b-1). */
  get tokenQr3() {
    return variable('E2E_TOKEN_QR_3')
  },
  get tokenQr4() {
    return variable('E2E_TOKEN_QR_4')
  },
  /** Lucía (2.º A): carnet solo para el arranque sin red (F12b-2). */
  get tokenQr5() {
    return variable('E2E_TOKEN_QR_5')
  },
}

/** Inicia sesión por la pantalla de ingreso y espera el inicio. */
export async function ingresar(page: Page, rol: Rol) {
  const cuenta = CUENTAS[rol]
  await page.goto('/ingresar')
  await page.getByLabel('Correo electrónico').fill(cuenta.correo)
  await page.getByLabel('Contraseña', { exact: true }).fill(cuenta.contrasena)
  await page.getByRole('button', { name: 'Ingresar' }).click()
  await expect(page.getByRole('heading', { name: saludo(cuenta.nombres) })).toBeVisible()
}

/**
 * Despliega un submenú del menú lateral (W15) si está plegado. El nombre del botón empieza por
 * el del grupo y puede seguir con su contador («Seguimiento 8 por atender»).
 */
export async function desplegarMenu(page: Page, grupo: string) {
  const boton = page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('button', { name: new RegExp(`^${grupo}`) })
  // Quien solo es docente ve el menú sin grupos (05-12-2026): no hay nada que desplegar.
  await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
  if ((await boton.count()) === 0) return
  if ((await boton.getAttribute('aria-expanded')) === 'false') await boton.click()
  await expect(boton).toHaveAttribute('aria-expanded', 'true')
}

/**
 * Cierra la sesión desde el menú y espera a que termine. Si la prueba navega antes, el cierre no
 * llega al servidor y la página siguiente vuelve a entrar con la cuenta anterior.
 */
export async function cerrarSesion(page: Page) {
  await page.getByRole('button', { name: 'Cerrar sesión / cambiar operador' }).click()
  await expect(
    page.getByText('La siguiente persona puede ingresar con su propia cuenta.'),
  ).toBeVisible()
}

/** El saludo de Inicio («Buenos días, Ana»): cambia según la hora de Lima. */
export function saludo(nombres: string): RegExp {
  return new RegExp(`^(Buenos días|Buenas tardes|Buenas noches), ${nombres}$`)
}

/** Token de acceso de Auth (contraseña) para llamar a la API directamente. */
export async function tokenDeAuth(rol: Rol): Promise<string> {
  const contexto = await request.newContext()
  const respuesta = await contexto.post(`${ENTORNO.supabase}/auth/v1/token?grant_type=password`, {
    headers: { apikey: ENTORNO.clavePublica },
    data: { email: CUENTAS[rol].correo, password: CUENTAS[rol].contrasena },
  })
  expect(respuesta.ok(), 'Auth debe aceptar la contraseña de prueba').toBeTruthy()
  const cuerpo = (await respuesta.json()) as { access_token: string }
  await contexto.dispose()
  return cuerpo.access_token
}

/** Ruta completa de la API (el prefijo /api/v1 no sobrevive a baseURL + ruta absoluta). */
export const ruta = (camino: string) => `${ENTORNO.api}${camino}`

/** Contexto HTTP contra la API con la sesión del rol (la sesión queda registrada en el servidor). */
export async function apiComo(rol: Rol): Promise<APIRequestContext> {
  const token = await tokenDeAuth(rol)
  const contexto = await request.newContext({
    extraHTTPHeaders: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  const inicio = await contexto.post(ruta('/sesion/iniciar'))
  expect(inicio.ok(), 'la API debe registrar la sesión').toBeTruthy()
  return contexto
}

export function nuevoOperationId(): string {
  return crypto.randomUUID()
}

/** Fecha escolar de hoy (America/Lima) en ISO. */
export function hoyLima(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

/** Último día lectivo (lunes a viernes) anterior a hoy, en ISO. */
export function ultimoDiaLectivoAnterior(): string {
  const [a, m, d] = hoyLima().split('-').map(Number)
  const fecha = new Date(Date.UTC(a!, m! - 1, d!))
  do {
    fecha.setUTCDate(fecha.getUTCDate() - 1)
  } while (fecha.getUTCDay() === 0 || fecha.getUTCDay() === 6)
  return fecha.toISOString().slice(0, 10)
}

/** Primer día del mes anterior, en ISO (null si no cae en el año escolar de hoy). */
export function mesAnterior(): string | null {
  const [a, m] = hoyLima().split('-').map(Number)
  if (m === 1) return null
  return `${a}-${String(m! - 1).padStart(2, '0')}-01`
}

/** Primer día de lunes a viernes de un mes (ISO `AAAA-MM-01`), en ISO. */
export function primerDiaLectivo(mes: string): string {
  const fecha = new Date(`${mes.slice(0, 7)}-01T12:00:00Z`)
  while (fecha.getUTCDay() === 0 || fecha.getUTCDay() === 6)
    fecha.setUTCDate(fecha.getUTCDate() + 1)
  return fecha.toISOString().slice(0, 10)
}

type Correo = { ID: string; To: { Address: string }[]; Subject: string }

/**
 * Último correo capturado por Mailpit para un destinatario (nunca sale un correo real).
 * Con `asunto`, espera a que llegue uno con ese asunto (y no toma uno anterior).
 */
export async function ultimoCorreoPara(
  destinatario: string,
  asunto?: string,
): Promise<{ asunto: string; texto: string; enlaces: string[] }> {
  const contexto = await request.newContext({ baseURL: ENTORNO.correo })
  let elegido: Correo | undefined
  await expect
    .poll(
      async () => {
        const lista = await contexto.get('/api/v1/messages?limit=50')
        const cuerpo = (await lista.json()) as { messages: Correo[] }
        elegido = cuerpo.messages.find(
          (m) => m.To.some((t) => t.Address === destinatario) && (!asunto || m.Subject === asunto),
        )
        return Boolean(elegido)
      },
      { timeout: 20_000, message: `debe llegar un correo a ${destinatario}` },
    )
    .toBeTruthy()
  const detalle = await contexto.get(`/api/v1/message/${elegido!.ID}`)
  const cuerpo = (await detalle.json()) as { HTML: string; Text: string }
  const enlaces = [...(cuerpo.HTML + '\n' + cuerpo.Text).matchAll(/https?:\/\/[^\s"'<>]+/g)].map(
    (m) => m[0].replace(/&amp;/g, '&'),
  )
  await contexto.dispose()
  return { asunto: elegido!.Subject, texto: cuerpo.Text, enlaces }
}

/** Cuántos correos capturó Mailpit para un destinatario (para comprobar que no se envió nada). */
export async function correosPara(destinatario: string): Promise<number> {
  const contexto = await request.newContext({ baseURL: ENTORNO.correo })
  const lista = await contexto.get('/api/v1/messages?limit=200')
  const cuerpo = (await lista.json()) as { messages: Correo[] }
  await contexto.dispose()
  return cuerpo.messages.filter((m) => m.To.some((t) => t.Address === destinatario)).length
}

type DatosHijo = { estudiante: string; fecha_nacimiento: string; grado: number; seccion: string }

/**
 * Registro público de una familia por la API (en pruebas no se verifica el CAPTCHA,
 * N-113), con una IP propia para que los límites no se mezclen. Devuelve el correo.
 */
export async function registrarFamilia(apellidos: string, hijo: DatosHijo): Promise<string> {
  const correo = `${apellidos.toLowerCase()}@familia.e2e`
  const contexto = await request.newContext({
    extraHTTPHeaders: {
      'X-Cliente-IP': `10.30.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
    },
  })
  const aviso = (await (await contexto.get(ruta('/familia/aviso-privacidad'))).json()) as {
    version: string
  }
  const respuesta = await contexto.post(ruta('/familia/registro'), {
    data: {
      operation_id: nuevoOperationId(),
      captcha: 'sin-captcha',
      correo,
      nombres: 'Rosa',
      apellidos,
      tipo_documento: 'DNI',
      numero_documento: '41234567',
      telefono: '987654321',
      privacidad_version: aviso.version,
      parentesco: 'MADRE',
      ...hijo,
    },
  })
  expect(respuesta.status(), await respuesta.text()).toBe(201)
  await contexto.dispose()
  return correo
}

/** Activa la cuenta desde el correo de Mailpit y deja a la familia en «Mi familia». */
export async function activarFamilia(page: Page, correo: string) {
  const enlace = (await ultimoCorreoPara(correo)).enlaces.find((e) => e.includes('type=invite'))
  await page.goto(enlace!)
  await page.getByLabel('Contraseña nueva').fill('FamiliaE2E2026')
  await page.getByLabel('Repite la contraseña').fill('FamiliaE2E2026')
  await page.getByRole('button', { name: 'Activar cuenta' }).click()
  // Nivel 1: el recorrido guiado también tiene un título «Mi familia» (N-188).
  await expect(page.getByRole('heading', { name: 'Mi familia', level: 1 })).toBeVisible()
}
