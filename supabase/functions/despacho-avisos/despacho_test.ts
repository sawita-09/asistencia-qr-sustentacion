import { assertEquals } from '@std/assert'
import { type Dependencias, despachar, type Entrega, type Opciones } from './despacho.ts'
import { clasificarFallaDeRed, clasificarRespuesta, type Resultado } from './resultado.ts'
import { crearManejador, leerConfiguracion, mismoToken } from './manejador.ts'

function entrega(n: number, canal = 'WEB_PUSH'): Entrega {
  return {
    entrega_id: `en${n}`,
    intento: 1,
    canal,
    destino: { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, p256dh: 'x', auth: 'y' },
    aviso: {
      id: `a${n}`,
      tipo: 'CLASIFICACION',
      correccion: false,
      estudiante_id: 'e1',
      nombre: 'Ana',
      fecha: '2026-10-23',
      datos: { clasificacion: 'FALTA' },
    },
  }
}

function falso(lotes: Entrega[][], estados: Record<string, number> = {}, fallaRegistro = new Set<string>()) {
  const registros: [string, Resultado, string | null][] = []
  const enviados: string[] = []
  let reloj = 0
  const dep: Dependencias = {
    reclamar: () => Promise.resolve(lotes.shift() ?? []),
    registrar: (id, _intento, resultado, error) => {
      if (fallaRegistro.has(id)) return Promise.reject(new Error('409'))
      registros.push([id, resultado, error])
      return Promise.resolve()
    },
    enviar: (destino, notificacion) => {
      enviados.push(`${destino.endpoint}|${notificacion.cuerpo}`)
      return Promise.resolve(clasificarRespuesta(estados[destino.endpoint] ?? 201))
    },
    ahora: () => (reloj += 1000),
  }
  return { dep, registros, enviados }
}

const opciones: Opciones = { limite: 2, vueltas: 5, presupuestoMs: 60_000, simultaneos: 2 }

Deno.test('respuestas del servicio de avisos', () => {
  assertEquals(clasificarRespuesta(201), { resultado: 'ENVIADA', error: null })
  assertEquals(clasificarRespuesta(410).resultado, 'SUSCRIPCION_CADUCADA')
  assertEquals(clasificarRespuesta(404).resultado, 'SUSCRIPCION_CADUCADA')
  assertEquals(clasificarRespuesta(429), { resultado: 'ERROR_TEMPORAL', error: 'http_429' })
  assertEquals(clasificarRespuesta(503).resultado, 'ERROR_TEMPORAL')
  assertEquals(clasificarRespuesta(413), { resultado: 'ERROR_PERMANENTE', error: 'http_413' })
  assertEquals(clasificarFallaDeRed(new DOMException('t', 'TimeoutError')), {
    resultado: 'ERROR_TEMPORAL',
    error: 'tiempo_agotado',
  })
  assertEquals(clasificarFallaDeRed(new TypeError('dns')).error, 'sin_conexion')
})

Deno.test('envía cada entrega reclamada y registra su resultado', async () => {
  const { dep, registros, enviados } = falso([[entrega(1), entrega(2)], [entrega(3)]], {
    'https://fcm.googleapis.com/fcm/send/2': 410,
    'https://fcm.googleapis.com/fcm/send/3': 503,
  })
  const resumen = await despachar(dep, opciones)
  assertEquals(resumen, { reclamadas: 3, enviadas: 1, reintentos: 1, fallidas: 0, caducadas: 1, sin_registrar: 0 })
  assertEquals(registros, [
    ['en1', 'ENVIADA', null],
    ['en2', 'SUSCRIPCION_CADUCADA', 'http_410'],
    ['en3', 'ERROR_TEMPORAL', 'http_503'],
  ])
  assertEquals(enviados[0], 'https://fcm.googleapis.com/fcm/send/1|Ana: falta del 23/10')
})

Deno.test('un lote incompleto termina el ciclo; un canal desconocido no se envía', async () => {
  const { dep, registros, enviados } = falso([[entrega(1, 'SMS')], [entrega(2)]])
  const resumen = await despachar(dep, opciones)
  assertEquals(resumen.reclamadas, 1)
  assertEquals(enviados.length, 0)
  assertEquals(registros, [['en1', 'ERROR_PERMANENTE', 'canal_no_soportado']])
})

Deno.test('respeta el máximo de vueltas y el presupuesto de tiempo', async () => {
  const lotes = Array.from({ length: 10 }, (_, i) => [entrega(2 * i), entrega(2 * i + 1)])
  assertEquals((await despachar(falso(lotes.slice()).dep, { ...opciones, vueltas: 3 })).reclamadas, 6)
  assertEquals((await despachar(falso(lotes.slice()).dep, { ...opciones, presupuestoMs: 2500 })).reclamadas, 4)
})

Deno.test('si no se puede registrar, sigue con las demás', async () => {
  const { dep, registros } = falso([[entrega(1), entrega(2)]], {}, new Set(['en1']))
  const resumen = await despachar(dep, opciones)
  assertEquals(resumen.sin_registrar, 1)
  assertEquals(registros.map((r) => r[0]), ['en2'])
})

// Punto de entrada -------------------------------------------------------------------------------------
const config = {
  token: 'secreto-compartido',
  supabaseUrl: 'http://127.0.0.1:54321',
  clave: 'sb_secret_x',
  vapidPublica: 'p',
  vapidPrivada: 'q',
  vapidContacto: 'mailto:prueba@example.com',
}

Deno.test('compara el token en tiempo constante', () => {
  assertEquals(mismoToken('secreto-compartido', 'secreto-compartido'), true)
  assertEquals(mismoToken('secreto-compartid', 'secreto-compartido'), false)
  assertEquals(mismoToken('secreto-compartido-mas', 'secreto-compartido'), false)
  assertEquals(mismoToken('', 'secreto-compartido'), false)
})

Deno.test('la configuración exige todos los secretos y un contacto mailto: (N-165)', () => {
  const env = {
    DESPACHO_TOKEN: 't',
    SUPABASE_URL: 'u',
    SUPABASE_SERVICE_ROLE_KEY: 'k',
    VAPID_PUBLIC_KEY: 'p',
    VAPID_PRIVATE_KEY: 'q',
    VAPID_SUBJECT: 'mailto:a@b.c',
  } as Record<string, string>
  assertEquals(leerConfiguracion((n) => env[n])?.clave, 'k')
  assertEquals(
    leerConfiguracion((n) => ({ ...env, CLAVE_SECRETA: 'sb_secret_z' } as Record<string, string>)[n])?.clave,
    'sb_secret_z',
  )
  assertEquals(leerConfiguracion((n) => ({ ...env, VAPID_SUBJECT: 'a@b.c' } as Record<string, string>)[n]), null)
  assertEquals(leerConfiguracion((n) => ({ ...env, VAPID_PRIVATE_KEY: '' } as Record<string, string>)[n]), null)
})

Deno.test('sin el token correcto no se reclama nada', async () => {
  let reclamos = 0
  const { dep } = falso([])
  const manejador = crearManejador(config, () => ({ ...dep, reclamar: () => (reclamos++, Promise.resolve([])) }))
  const pedir = (token?: string) =>
    manejador(new Request('http://x/', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {} }))
  assertEquals((await pedir()).status, 401)
  assertEquals((await pedir('otro')).status, 401)
  assertEquals((await manejador(new Request('http://x/'))).status, 405)
  assertEquals(reclamos, 0)
  assertEquals((await pedir('secreto-compartido')).status, 200)
  assertEquals(reclamos, 1)
})

Deno.test('sin configuración responde 503 y no reclama', async () => {
  let reclamos = 0
  const manejador = crearManejador(
    null,
    () => ({ ...falso([]).dep, reclamar: () => (reclamos++, Promise.resolve([])) }),
  )
  const r = await manejador(new Request('http://x/', { method: 'POST', headers: { Authorization: 'Bearer x' } }))
  assertEquals(r.status, 503)
  assertEquals(reclamos, 0)
})
