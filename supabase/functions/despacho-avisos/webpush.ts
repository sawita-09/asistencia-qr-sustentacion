/**
 * Envío Web Push (RFC 8030/8291/8292). La biblioteca `web-push` solo cifra el contenido y
 * firma con VAPID; el envío lo hace `fetch`, con tiempo máximo, para controlar los errores.
 */
import webpush from 'web-push'
import type { Destino } from './despacho.ts'
import { type Clasificado, clasificarFallaDeRed, clasificarRespuesta } from './resultado.ts'
import type { Notificacion } from './texto.ts'

export interface Vapid {
  publica: string
  privada: string
  /** mailto: del contacto (N-165). */
  contacto: string
}

/** El servicio guarda el aviso hasta 12 horas si el celular está apagado (N-151). */
export const TTL_SEGUNDOS = 12 * 60 * 60
export const TIEMPO_MAXIMO_MS = 10_000

export function crearEnvio(vapid: Vapid, hacerFetch: typeof fetch = fetch) {
  return async (destino: Destino, notificacion: Notificacion): Promise<Clasificado> => {
    let pedido
    try {
      pedido = webpush.generateRequestDetails(
        { endpoint: destino.endpoint, keys: { p256dh: destino.p256dh, auth: destino.auth } },
        JSON.stringify(notificacion),
        {
          vapidDetails: { subject: vapid.contacto, publicKey: vapid.publica, privateKey: vapid.privada },
          TTL: TTL_SEGUNDOS,
          contentEncoding: 'aes128gcm',
          urgency: 'normal',
        },
      )
    } catch {
      // Claves del navegador inválidas: reintentar no sirve.
      return { resultado: 'ERROR_PERMANENTE', error: 'destino_invalido' }
    }
    try {
      const respuesta = await hacerFetch(pedido.endpoint, {
        method: 'POST',
        headers: pedido.headers as Record<string, string>,
        body: new Uint8Array(pedido.body as Uint8Array),
        signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
      })
      await respuesta.body?.cancel()
      return clasificarRespuesta(respuesta.status)
    } catch (error) {
      return clasificarFallaDeRed(error)
    }
  }
}
