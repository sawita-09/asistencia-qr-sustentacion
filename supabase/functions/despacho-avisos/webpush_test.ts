/**
 * Cifrado y firma reales: un receptor local hace de servicio de avisos y de navegador
 * (descifra con la clave privada de la suscripción, como haría el celular).
 */
import { assert, assertEquals, assertMatch } from '@std/assert'
import { Buffer } from 'node:buffer'
import crypto from 'node:crypto'
import * as ece from 'http_ece'
import webpush from 'web-push'
import { crearEnvio } from './webpush.ts'
import type { Notificacion } from './texto.ts'

const notificacion: Notificacion = {
  titulo: 'Asistencia · I. E. Alfonso Ugarte',
  cuerpo: 'Ana ingresó a las 07:42 · Tardanza',
  url: '/familia/estudiantes/e1?fecha=2026-10-23',
  etiqueta: 'dia-e1-2026-10-23',
}

function navegador() {
  const ecdh = crypto.createECDH('prime256v1')
  ecdh.generateKeys()
  return { ecdh, p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') }
}

function receptor(estado: number, alRecibir: (pedido: Request, cuerpo: Uint8Array) => void) {
  const servidor = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen() {} }, async (pedido) => {
    alRecibir(pedido, new Uint8Array(await pedido.arrayBuffer()))
    return new Response(null, { status: estado })
  })
  return servidor
}

Deno.test('el aviso llega cifrado, firmado con VAPID y el navegador lo descifra', async () => {
  const vapid = webpush.generateVAPIDKeys()
  const nav = navegador()
  let cabeceras: Headers | null = null
  let cuerpo: Uint8Array | null = null
  const servidor = receptor(201, (p, c) => {
    cabeceras = p.headers
    cuerpo = c
  })
  try {
    const enviar = crearEnvio({
      publica: vapid.publicKey,
      privada: vapid.privateKey,
      contacto: 'mailto:prueba@example.com',
    })
    const r = await enviar(
      { endpoint: `http://127.0.0.1:${servidor.addr.port}/push/1`, p256dh: nav.p256dh, auth: nav.auth },
      notificacion,
    )
    assertEquals(r, { resultado: 'ENVIADA', error: null })
    const h = cabeceras as unknown as Headers
    assertEquals(h.get('content-encoding'), 'aes128gcm')
    assertEquals(h.get('ttl'), '43200')
    assertMatch(h.get('authorization') ?? '', /^vapid t=.+, k=/)
    const claro = ece.decrypt(Buffer.from(cuerpo!), {
      version: 'aes128gcm',
      privateKey: nav.ecdh,
      authSecret: nav.auth,
    })
    assertEquals(JSON.parse(claro.toString('utf8')), notificacion)
    assert(!new TextDecoder().decode(cuerpo!).includes('Ana'), 'el servicio de avisos no puede leer el contenido')
  } finally {
    await servidor.shutdown()
  }
})

Deno.test('el servicio responde 410: suscripción caducada', async () => {
  const vapid = webpush.generateVAPIDKeys()
  const nav = navegador()
  const servidor = receptor(410, () => {})
  try {
    const enviar = crearEnvio({
      publica: vapid.publicKey,
      privada: vapid.privateKey,
      contacto: 'mailto:prueba@example.com',
    })
    const r = await enviar({
      endpoint: `http://127.0.0.1:${servidor.addr.port}/push/1`,
      p256dh: nav.p256dh,
      auth: nav.auth,
    }, notificacion)
    assertEquals(r, { resultado: 'SUSCRIPCION_CADUCADA', error: 'http_410' })
  } finally {
    await servidor.shutdown()
  }
})

Deno.test('claves del navegador inválidas: error permanente, sin enviar', async () => {
  const vapid = webpush.generateVAPIDKeys()
  let llamadas = 0
  const enviar = crearEnvio(
    { publica: vapid.publicKey, privada: vapid.privateKey, contacto: 'mailto:prueba@example.com' },
    () => (llamadas++, Promise.resolve(new Response(null, { status: 201 }))),
  )
  const r = await enviar(
    { endpoint: 'https://fcm.googleapis.com/fcm/send/1', p256dh: 'corta', auth: 'x' },
    notificacion,
  )
  assertEquals(r, { resultado: 'ERROR_PERMANENTE', error: 'destino_invalido' })
  assertEquals(llamadas, 0)
})

Deno.test('sin respuesta del servicio: reintento', async () => {
  const vapid = webpush.generateVAPIDKeys()
  const nav = navegador()
  const enviar = crearEnvio(
    { publica: vapid.publicKey, privada: vapid.privateKey, contacto: 'mailto:prueba@example.com' },
    () => Promise.reject(new TypeError('sin red')),
  )
  const r = await enviar(
    { endpoint: 'https://fcm.googleapis.com/fcm/send/1', p256dh: nav.p256dh, auth: nav.auth },
    notificacion,
  )
  assertEquals(r, { resultado: 'ERROR_TEMPORAL', error: 'sin_conexion' })
})
