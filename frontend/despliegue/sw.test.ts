// @vitest-environment node
/**
 * El service worker del sitio (`public/sw.js`) ejecutado en un entorno simulado: `self`,
 * `caches` y `fetch` falsos, sin navegador. Comprueba la caché del armazón (N-198, ADR-16) y que
 * los avisos al celular (F11e) siguen funcionando.
 */
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import { describe, expect, test, vi } from 'vitest'

import { inyectarArmazon } from './armazon.ts'

const ORIGEN = 'https://sitio.prueba'
const CODIGO = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const ARMAZON = {
  version: 'v1',
  archivos: ['/', '/assets/index-AbC123.js', '/iconos/icono-192.png'],
}

type Manejador = (evento: unknown) => void

/** Como en el navegador: una dirección relativa se resuelve contra el origen del sitio. */
class PedidoDelSitio extends Request {
  constructor(entrada: string | URL | Request, opciones?: RequestInit) {
    super(typeof entrada === 'string' ? new URL(entrada, ORIGEN) : entrada, opciones)
  }
}

type Guardado = { origen: string | null; respuesta: Response }

/**
 * Cachés en memoria con la parte de la API que usa el service worker. Como el navegador, respetan
 * `Vary: Origin` (lo envía `vite preview`): un pedido con otro `Origin` no coincide salvo con
 * `ignoreVary`.
 */
function cachesFalsas(red: (pedido: Request) => Promise<Response>) {
  const almacen = new Map<string, Map<string, Guardado>>()
  const clave = (pedido: Request | string) =>
    new URL(String(typeof pedido === 'string' ? pedido : pedido.url), ORIGEN).href
  const origen = (pedido: Request | string) =>
    typeof pedido === 'string' ? null : pedido.headers.get('Origin')
  const buscar = (
    cache: Map<string, Guardado>,
    pedido: Request | string,
    opciones?: { ignoreVary?: boolean },
  ) => {
    const guardado = cache.get(clave(pedido))
    if (!guardado) return undefined
    const variaPorOrigen = /origin/i.test(guardado.respuesta.headers.get('Vary') ?? '')
    if (variaPorOrigen && !opciones?.ignoreVary && guardado.origen !== origen(pedido)) {
      return undefined
    }
    return guardado.respuesta.clone()
  }
  const abrir = (nombre: string) => {
    if (!almacen.has(nombre)) almacen.set(nombre, new Map())
    const cache = almacen.get(nombre)!
    return {
      addAll: async (pedidos: Request[]) => {
        const respuestas = await Promise.all(pedidos.map((p) => red(p)))
        if (respuestas.some((r) => !r.ok)) throw new TypeError('addAll: respuesta no válida')
        pedidos.forEach((p, i) =>
          cache.set(clave(p), { origen: origen(p), respuesta: respuestas[i]! }),
        )
      },
      match: async (pedido: Request | string, opciones?: { ignoreVary?: boolean }) =>
        buscar(cache, pedido, opciones),
    }
  }
  return {
    almacen,
    api: {
      open: vi.fn(async (nombre: string) => abrir(nombre)),
      keys: async () => [...almacen.keys()],
      delete: async (nombre: string) => almacen.delete(nombre),
      match: async (pedido: Request | string, opciones?: { ignoreVary?: boolean }) => {
        for (const cache of almacen.values()) {
          const encontrada = buscar(cache, pedido, opciones)
          if (encontrada) return encontrada
        }
        return undefined
      },
    },
  }
}

function cargar({ inyectado = true }: { inyectado?: boolean } = {}) {
  const manejadores = new Map<string, Manejador>()
  // Como `vite preview`: las respuestas varían según el `Origin` del pedido.
  const red = vi.fn(
    async (pedido: Request) =>
      new Response(`red:${new URL(pedido.url).pathname}`, { headers: { Vary: 'Origin' } }),
  )
  const caches = cachesFalsas((pedido) => red(pedido))
  const self = {
    location: { origin: ORIGEN },
    addEventListener: (tipo: string, manejador: Manejador) => manejadores.set(tipo, manejador),
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}), matchAll: vi.fn(async () => []), openWindow: vi.fn() },
    registration: { showNotification: vi.fn(async () => {}) },
  }
  runInNewContext(inyectado ? inyectarArmazon(CODIGO, ARMAZON) : CODIGO, {
    self,
    caches: caches.api,
    fetch: (pedido: Request) => red(pedido),
    URL,
    Request: PedidoDelSitio,
    Response,
  })

  async function disparar(tipo: string, extra: Record<string, unknown> = {}) {
    const esperas: Promise<unknown>[] = []
    let respuesta: Promise<Response> | undefined
    manejadores.get(tipo)!({
      ...extra,
      waitUntil: (p: Promise<unknown>) => esperas.push(p),
      respondWith: (p: Promise<Response>) => {
        respuesta = p
      },
    })
    await Promise.all(esperas)
    return respuesta
  }

  /**
   * Una petición del navegador; `navegar` imita abrir o recargar una página. Las demás llevan
   * `Origin`, como los scripts de módulo (`crossorigin`) que pide `index.html`.
   */
  function pedir(ruta: string, { navegar = false, metodo = 'GET' } = {}) {
    const pedido = new Request(new URL(ruta, ORIGEN), {
      method: metodo,
      headers: navegar ? {} : { Origin: ORIGEN },
    })
    // `mode: 'navigate'` no se puede construir fuera del navegador.
    Object.defineProperty(pedido, 'mode', { value: navegar ? 'navigate' : 'cors' })
    return disparar('fetch', { request: pedido })
  }

  async function instalar() {
    await disparar('install')
    await disparar('activate')
    red.mockClear()
  }

  return { self, red, caches, disparar, pedir, instalar }
}

describe('instalación y activación', () => {
  test('guarda exactamente el armazón, pedido sin la caché del navegador', async () => {
    const sw = cargar()
    await sw.disparar('install')
    expect(sw.self.skipWaiting).toHaveBeenCalled()
    const pedidos = sw.red.mock.calls.map(([p]) => p)
    expect(pedidos.map((p) => new URL(p.url).pathname)).toEqual(ARMAZON.archivos)
    expect(pedidos.every((p) => p.cache === 'reload')).toBe(true)
    expect([...sw.caches.almacen.keys()]).toEqual(['armazon-v1'])
  })

  test('al activarse borra las cachés viejas del armazón y deja las demás', async () => {
    const sw = cargar()
    await sw.caches.api.open('armazon-v0')
    await sw.caches.api.open('otra-cosa')
    await sw.disparar('install')
    await sw.disparar('activate')
    expect([...sw.caches.almacen.keys()].sort()).toEqual(['armazon-v1', 'otra-cosa'])
    expect(sw.self.clients.claim).toHaveBeenCalled()
  })

  test('si falla un archivo se instala igual (los avisos siguen) pero sin caché a medias', async () => {
    const sw = cargar()
    sw.red.mockImplementation(async (pedido: Request) =>
      pedido.url.endsWith('.png') ? new Response('', { status: 404 }) : new Response('ok'),
    )
    await sw.disparar('install')
    expect(sw.self.skipWaiting).toHaveBeenCalled()
    expect(sw.caches.almacen.has('armazon-v1')).toBe(false)
  })

  test('en desarrollo (sin armazón inyectado) no guarda nada ni intercepta', async () => {
    const sw = cargar({ inyectado: false })
    await sw.disparar('install')
    await sw.disparar('activate')
    expect(sw.red).not.toHaveBeenCalled()
    expect(sw.caches.api.open).not.toHaveBeenCalled()
    expect(sw.caches.almacen.size).toBe(0)
    expect(await sw.pedir('/asistencia/escaner', { navegar: true })).toBeUndefined()
  })
})

describe('peticiones', () => {
  test('una página va primero a la red', async () => {
    const sw = cargar()
    await sw.instalar()
    const respuesta = await sw.pedir('/asistencia/escaner', { navegar: true })
    expect(await respuesta!.text()).toBe('red:/asistencia/escaner')
  })

  test('sin red, cualquier página usa la copia de la aplicación', async () => {
    const sw = cargar()
    await sw.instalar()
    sw.red.mockRejectedValue(new TypeError('Failed to fetch'))
    const respuesta = await sw.pedir('/asistencia/escaner?modo=SALIDA', { navegar: true })
    expect(await respuesta!.text()).toBe('red:/')
  })

  test('sin red y sin copia, la página falla como sin service worker', async () => {
    const sw = cargar()
    sw.red.mockRejectedValue(new TypeError('Failed to fetch'))
    await sw.disparar('install')
    await sw.disparar('activate')
    await expect(sw.pedir('/', { navegar: true })).rejects.toThrow('Failed to fetch')
  })

  test('un archivo con huella sale de la caché sin tocar la red', async () => {
    const sw = cargar()
    await sw.instalar()
    const respuesta = await sw.pedir('/assets/index-AbC123.js')
    expect(await respuesta!.text()).toBe('red:/assets/index-AbC123.js')
    expect(sw.red).not.toHaveBeenCalled()
  })

  test('un archivo del armazón que falta en la caché se pide a la red', async () => {
    const sw = cargar()
    await sw.instalar()
    sw.caches.almacen.clear()
    const respuesta = await sw.pedir('/iconos/icono-192.png')
    expect(await respuesta!.text()).toBe('red:/iconos/icono-192.png')
  })

  test.each([
    ['la API', '/api/v1/sesion/yo', {}],
    ['la API al navegar', '/api/v1/health', { navegar: true }],
    ['un archivo que no es del armazón', '/capturas/escaner.png', {}],
    ['otro sitio (Supabase)', 'https://abc.supabase.co/auth/v1/token', {}],
    ['un POST', '/assets/index-AbC123.js', { metodo: 'POST' }],
  ])('no intercepta %s', async (_nombre, ruta, opciones) => {
    const sw = cargar()
    await sw.instalar()
    expect(await sw.pedir(ruta, opciones)).toBeUndefined()
  })
})

describe('avisos al celular (F11e)', () => {
  test('sigue mostrando el aviso que llega', async () => {
    const sw = cargar()
    await sw.disparar('push', {
      data: { json: () => ({ titulo: 'Ingreso', cuerpo: 'Ana ingresó', url: '/familia' }) },
    })
    expect(sw.self.registration.showNotification).toHaveBeenCalledWith(
      'Ingreso',
      expect.objectContaining({ body: 'Ana ingresó', data: { url: '/familia' } }),
    )
  })
})
