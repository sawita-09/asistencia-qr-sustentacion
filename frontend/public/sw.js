/*
 * Service worker del sitio. Hace dos cosas:
 *
 * 1. Avisos al celular (F11e, RF-NOT-01): los muestra y abre la asistencia del día al tocarlos
 *    (N-161). El contenido llega cifrado desde la Edge Function (N-156).
 * 2. Arranque sin red (F12b-2, N-198, ADR-16): guarda solo el armazón de la compilación
 *    (página, JS y CSS con huella, íconos, escudo y manifiesto). Nunca la API ni datos.
 */
const TITULO = 'Asistencia · I. E. Alfonso Ugarte'

// Lo reemplaza el plugin `armazon-sin-red` al compilar con { version, archivos }. En desarrollo
// queda null: no se guarda nada ni se intercepta ninguna petición.
const ARMAZON = null
const PREFIJO_CACHE = 'armazon-'
const CACHE = ARMAZON ? PREFIJO_CACHE + ARMAZON.version : null
// La copia es de una sola compilación: no varía. Sin esto, un servidor que responde `Vary: Origin`
// deja sin copia los scripts de módulo, que el navegador pide con `Origin`.
const SIN_VARY = { ignoreVary: true }

async function guardarArmazon() {
  const cache = await caches.open(CACHE)
  try {
    // Sin la caché del navegador: la copia debe ser la de esta compilación.
    await cache.addAll(ARMAZON.archivos.map((ruta) => new Request(ruta, { cache: 'reload' })))
  } catch {
    // Sin caché a medias; el service worker se instala igual para no cortar los avisos.
    await caches.delete(CACHE)
  }
}

async function borrarCachesViejas() {
  const nombres = await caches.keys()
  await Promise.all(
    nombres
      .filter((nombre) => nombre.startsWith(PREFIJO_CACHE) && nombre !== CACHE)
      .map((nombre) => caches.delete(nombre)),
  )
}

self.addEventListener('install', (evento) => {
  self.skipWaiting()
  if (CACHE) evento.waitUntil(guardarArmazon())
})

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    (async () => {
      if (CACHE) await borrarCachesViejas()
      await self.clients.claim()
    })(),
  )
})

/** Página: primero la red y, si no hay, la copia de la aplicación (el enrutador decide). */
async function pagina(pedido) {
  try {
    return await fetch(pedido)
  } catch (error) {
    const copia = await (await caches.open(CACHE)).match('/', SIN_VARY)
    if (copia) return copia
    throw error
  }
}

/** Archivo del armazón: primero la caché (tiene huella o cambia con la versión). */
async function archivo(pedido) {
  const copia = await (await caches.open(CACHE)).match(pedido, SIN_VARY)
  return copia ?? fetch(pedido)
}

self.addEventListener('fetch', (evento) => {
  if (!CACHE) return
  const pedido = evento.request
  const url = new URL(pedido.url)
  // Solo lectura del propio sitio; la API y Supabase siempre van a la red.
  if (pedido.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return
  if (pedido.mode === 'navigate') {
    evento.respondWith(pagina(pedido))
  } else if (ARMAZON.archivos.includes(url.pathname)) {
    evento.respondWith(archivo(pedido))
  }
})

self.addEventListener('push', (evento) => {
  let datos = {}
  try {
    datos = evento.data ? evento.data.json() : {}
  } catch {
    datos = {}
  }
  const etiqueta = typeof datos.etiqueta === 'string' ? datos.etiqueta : undefined
  evento.waitUntil(
    self.registration.showNotification(typeof datos.titulo === 'string' ? datos.titulo : TITULO, {
      body: typeof datos.cuerpo === 'string' ? datos.cuerpo : 'Tienes un aviso de asistencia.',
      icon: '/iconos/icono-192.png',
      lang: 'es',
      // Un aviso nuevo de la clasificación del día reemplaza al anterior (N-147).
      tag: etiqueta,
      renotify: Boolean(etiqueta),
      data: { url: typeof datos.url === 'string' ? datos.url : '/familia' },
    }),
  )
})

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close()
  const destino = new URL(evento.notification.data?.url ?? '/familia', self.location.origin)
  // Solo direcciones del propio sitio.
  const url =
    destino.origin === self.location.origin ? destino.href : self.location.origin + '/familia'
  evento.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const ventana of ventanas) {
        if (new URL(ventana.url).origin === self.location.origin && 'focus' in ventana) {
          const enfocada = await ventana.focus()
          await (enfocada ?? ventana).navigate(url).catch(() => self.clients.openWindow(url))
          return
        }
      }
      await self.clients.openWindow(url)
    })(),
  )
})
