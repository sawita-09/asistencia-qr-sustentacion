/*
 * Service worker de los avisos al celular (F11e, RF-NOT-01). Solo muestra los avisos y
 * abre la asistencia del día al tocarlos (N-161). No guarda nada en caché: el uso sin
 * conexión es de E4. El contenido llega cifrado desde la Edge Function (N-156).
 */
const TITULO = 'Asistencia · I. E. Alfonso Ugarte'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (evento) => evento.waitUntil(self.clients.claim()))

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
