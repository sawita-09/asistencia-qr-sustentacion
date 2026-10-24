/**
 * Avisos al celular del lado del navegador (F11e): service worker, permiso y suscripción
 * Web Push. Las reglas (quién recibe, cuántos celulares) las decide la base de datos.
 */

export const RUTA_SERVICE_WORKER = '/sw.js'

export type SoporteAvisos =
  | 'soportado'
  /** iPhone o iPad sin instalar en la pantalla de inicio: Apple lo exige (N-162). */
  | 'instalar_en_ios'
  | 'no_soportado'

export interface DestinoNavegador {
  endpoint: string
  p256dh: string
  auth: string
}

export function esIos(
  agente = navigator.userAgent,
  puntosTactiles = navigator.maxTouchPoints,
): boolean {
  // iPadOS se presenta como Mac, pero con pantalla táctil.
  return /iPhone|iPad|iPod/.test(agente) || (/Macintosh/.test(agente) && puntosTactiles > 1)
}

/** Brave trae desactivado el servicio de avisos (no usa el de Google sin permiso). */
export async function esBrave(): Promise<boolean> {
  const brave = (navigator as Navigator & { brave?: { isBrave?: () => Promise<boolean> } }).brave
  return typeof brave?.isBrave === 'function' ? await brave.isBrave().catch(() => false) : false
}

export function instaladaEnInicio(): boolean {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone
  return standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true
}

export function soporteAvisos(): SoporteAvisos {
  const tiene = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (tiene) return 'soportado'
  return esIos() && !instaladaEnInicio() ? 'instalar_en_ios' : 'no_soportado'
}

export function permisoAvisos(): NotificationPermission {
  return 'Notification' in window ? Notification.permission : 'denied'
}

/** Clave pública VAPID (base64url) → bytes, como la pide PushManager. */
export function claveABytes(base64url: string): Uint8Array<ArrayBuffer> {
  const relleno = '='.repeat((4 - (base64url.length % 4)) % 4)
  const binario = atob((base64url + relleno).replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(new ArrayBuffer(binario.length))
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return bytes
}

function aDestino(suscripcion: PushSubscription): DestinoNavegador {
  const json = suscripcion.toJSON()
  return {
    endpoint: suscripcion.endpoint,
    p256dh: json.keys?.p256dh ?? '',
    auth: json.keys?.auth ?? '',
  }
}

/** Suscripción de este navegador, si existe (sin pedir permiso ni registrar nada). */
export async function suscripcionActual(): Promise<PushSubscription | null> {
  if (soporteAvisos() !== 'soportado') return null
  const registro = await navigator.serviceWorker.getRegistration(RUTA_SERVICE_WORKER)
  return (await registro?.pushManager.getSubscription()) ?? null
}

export async function endpointActual(): Promise<string | null> {
  return (await suscripcionActual())?.endpoint ?? null
}

/**
 * Pide permiso y suscribe este navegador. Debe llamarse desde un toque del usuario
 * (Safari lo exige). Devuelve null si la persona no dio permiso.
 */
export async function suscribir(clavePublica: string): Promise<DestinoNavegador | null> {
  const permiso = await Notification.requestPermission()
  if (permiso !== 'granted') return null
  await navigator.serviceWorker.register(RUTA_SERVICE_WORKER, { scope: '/' })
  const registro = await navigator.serviceWorker.ready
  const opciones = { userVisibleOnly: true, applicationServerKey: claveABytes(clavePublica) }
  try {
    return aDestino(await registro.pushManager.subscribe(opciones))
  } catch (error) {
    // Una suscripción hecha con otra clave VAPID (claves renovadas): se reemplaza.
    const anterior = await registro.pushManager.getSubscription()
    if (!anterior) throw error
    await anterior.unsubscribe()
    return aDestino(await registro.pushManager.subscribe(opciones))
  }
}

export async function desuscribir(): Promise<void> {
  await (await suscripcionActual())?.unsubscribe()
}
