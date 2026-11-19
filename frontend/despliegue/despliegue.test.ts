// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

import { archivoDeCabeceras, cabecerasDeSeguridad, politicaDeContenido } from './cabeceras.ts'
import { reenviarAlBackend } from './proxy.ts'

describe('cabeceras de seguridad (Base §11.2, D03)', () => {
  test('la CSP solo permite el propio sitio, Supabase y el CAPTCHA de Cloudflare', () => {
    const csp = politicaDeContenido('https://abc.supabase.co/')
    const directiva = (nombre: string) => csp.split('; ').find((d) => d.startsWith(`${nombre} `))
    // Turnstile (N-101): su script y su marco, nada más.
    expect(directiva('script-src')).toBe("script-src 'self' https://challenges.cloudflare.com")
    expect(directiva('frame-src')).toBe('frame-src https://challenges.cloudflare.com')
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).not.toContain('unsafe-inline')
    expect(csp).not.toContain('unsafe-eval')
  })

  test('HSTS solo con HTTPS; el archivo _headers aplica a todas las rutas', () => {
    expect(cabecerasDeSeguridad('http://127.0.0.1:54321', { https: false })).not.toHaveProperty(
      'Strict-Transport-Security',
    )
    const archivo = archivoDeCabeceras(
      cabecerasDeSeguridad('https://abc.supabase.co', { https: true }),
    )
    expect(archivo.startsWith('/*\n')).toBe(true)
    expect(archivo).toContain('  Strict-Transport-Security: max-age=31536000')
    expect(archivo).toContain('  Referrer-Policy: no-referrer')
    expect(archivo).toContain('/sw.js\n  Cache-Control: no-cache')
  })
})

describe('reenvío de /api al backend (Base §12.1)', () => {
  test('conserva ruta, consulta, método, cabeceras y cuerpo; quita las cookies', async () => {
    const enviar = vi.fn().mockResolvedValue(new Response('{}', { status: 201 }))
    const solicitud = new Request('https://sitio.pages.dev/api/v1/estudiantes?buscar=ana', {
      method: 'POST',
      headers: { Authorization: 'Bearer x', 'X-Request-ID': 'abcdefgh-1234', Cookie: 'a=b' },
      body: '{"operation_id":"1"}',
    })

    const respuesta = await reenviarAlBackend(solicitud, 'https://api.onrender.com', enviar)

    expect(respuesta.status).toBe(201)
    const [destino, opciones] = enviar.mock.calls[0]!
    expect(destino).toBe('https://api.onrender.com/api/v1/estudiantes?buscar=ana')
    expect(opciones.method).toBe('POST')
    const cabeceras = opciones.headers as Headers
    expect(cabeceras.get('authorization')).toBe('Bearer x')
    expect(cabeceras.get('x-request-id')).toBe('abcdefgh-1234')
    expect(cabeceras.get('cookie')).toBeNull()
    expect(new TextDecoder().decode(opciones.body as ArrayBuffer)).toBe('{"operation_id":"1"}')
  })

  test('«iniciar-sistema» redirige el navegador a la salud de la API sin llamarla (N-221)', async () => {
    const enviar = vi.fn()
    const respuesta = await reenviarAlBackend(
      new Request('https://sitio.pages.dev/api/v1/iniciar-sistema'),
      'https://api.onrender.com',
      enviar,
    )

    expect(respuesta.status).toBe(302)
    expect(respuesta.headers.get('Location')).toBe('https://api.onrender.com/api/v1/health')
    expect(respuesta.headers.get('Cache-Control')).toBe('no-store')
    // El sitio no llama a la API: quien la despierta es el navegador al seguir la redirección.
    expect(enviar).not.toHaveBeenCalled()
  })

  test('envía la IP que pone Cloudflare y descarta la que mande el navegador (N-112)', async () => {
    const enviar = vi.fn().mockResolvedValue(new Response('{}'))
    const conIp = new Request('https://sitio.pages.dev/api/v1/familia/registro', {
      headers: { 'CF-Connecting-IP': '190.12.34.56', 'X-Cliente-IP': '1.1.1.1' },
    })
    const sinIp = new Request('https://sitio.pages.dev/api/v1/familia/registro', {
      headers: { 'X-Cliente-IP': '1.1.1.1' },
    })

    await reenviarAlBackend(conIp, 'https://api.onrender.com', enviar)
    await reenviarAlBackend(sinIp, 'https://api.onrender.com', enviar)

    expect((enviar.mock.calls[0]![1].headers as Headers).get('x-cliente-ip')).toBe('190.12.34.56')
    expect((enviar.mock.calls[1]![1].headers as Headers).get('x-cliente-ip')).toBeNull()
  })

  test('con PROXY_SECRETO lo envía a la API y descarta el que mande el navegador (P1)', async () => {
    const enviar = vi.fn().mockResolvedValue(new Response('{}'))
    const solicitud = () =>
      new Request('https://sitio.pages.dev/api/v1/familia/registro', {
        headers: { 'CF-Connecting-IP': '190.12.34.56', 'X-Proxy-Secreto': 'inventado' },
      })

    await reenviarAlBackend(solicitud(), 'https://api.onrender.com', enviar, undefined, 'del-sitio')
    await reenviarAlBackend(solicitud(), 'https://api.onrender.com', enviar)

    const con = enviar.mock.calls[0]![1].headers as Headers
    expect(con.get('x-proxy-secreto')).toBe('del-sitio')
    expect(con.get('x-cliente-ip')).toBe('190.12.34.56')
    expect((enviar.mock.calls[1]![1].headers as Headers).get('x-proxy-secreto')).toBeNull()
  })

  test('sin backend configurado o si no responde, contesta con el formato de error de la API', async () => {
    const sinConfigurar = await reenviarAlBackend(
      new Request('https://s.dev/api/v1/health'),
      undefined,
    )
    expect(sinConfigurar.status).toBe(503)
    expect(((await sinConfigurar.json()) as { error: { codigo: string } }).error.codigo).toBe(
      'configuracion_incompleta',
    )

    const caida = await reenviarAlBackend(
      new Request('https://s.dev/api/v1/health'),
      'https://api.onrender.com',
      vi.fn().mockRejectedValue(new TypeError('fetch failed')),
    )
    expect(caida.status).toBe(502)
    expect(((await caida.json()) as { error: { codigo: string } }).error.codigo).toBe(
      'api_no_disponible',
    )
  })

  test('si la protección de Render responde con un desafío, reintenta y nunca devuelve ese HTML', async () => {
    const desafio = () =>
      new Response('<html>Just a moment...</html>', {
        status: 429,
        headers: { 'cf-mitigated': 'challenge', 'Content-Type': 'text/html' },
      })
    const esperas: number[] = []
    const esperar = async (ms: number) => {
      esperas.push(ms)
    }

    // Dos desafíos y luego la API: se devuelve la respuesta de la API.
    const enviar = vi
      .fn()
      .mockResolvedValueOnce(desafio())
      .mockResolvedValueOnce(desafio())
      .mockResolvedValueOnce(new Response('{"status":"ok"}', { status: 200 }))
    const respuesta = await reenviarAlBackend(
      new Request('https://s.dev/api/v1/health'),
      'https://api.onrender.com',
      enviar,
      esperar,
    )
    expect(respuesta.status).toBe(200)
    expect(enviar).toHaveBeenCalledTimes(3)
    expect(esperas.length).toBe(2)

    // Siempre desafío: error con el formato de la API (la interfaz lo trata como incierto),
    // nunca la página HTML de Cloudflare ni su estado 429.
    const siempre = vi.fn().mockImplementation(async () => desafio())
    const bloqueada = await reenviarAlBackend(
      new Request('https://s.dev/api/v1/health'),
      'https://api.onrender.com',
      siempre,
      esperar,
    )
    expect(siempre).toHaveBeenCalledTimes(3)
    expect(bloqueada.status).toBe(502)
    expect(bloqueada.headers.get('content-type')).toBe('application/json')
    expect(((await bloqueada.json()) as { error: { codigo: string } }).error.codigo).toBe(
      'api_no_disponible',
    )

    // Un 429 propio de la API (límite de peticiones) no es un desafío: se devuelve tal cual.
    const limite = vi.fn().mockResolvedValue(new Response('{}', { status: 429 }))
    const propia = await reenviarAlBackend(
      new Request('https://s.dev/api/v1/health'),
      'https://api.onrender.com',
      limite,
      esperar,
    )
    expect(propia.status).toBe(429)
    expect(limite).toHaveBeenCalledTimes(1)
  })

  test('el 429 de Render con la API hibernada se trata como «despertando»: reintenta y nunca pasa el texto plano (W13)', async () => {
    const hibernada = () =>
      new Response('Too Many Requests', {
        status: 429,
        headers: { 'x-render-routing': 'hibernate-rate-limited', 'Content-Type': 'text/plain' },
      })
    const esperar = async () => {}

    // Un 429 de hibernación y luego la API: se devuelve la respuesta de la API.
    const enviar = vi
      .fn()
      .mockResolvedValueOnce(hibernada())
      .mockResolvedValueOnce(new Response('{"status":"ok"}', { status: 200 }))
    const despierta = await reenviarAlBackend(
      new Request('https://s.dev/api/v1/health'),
      'https://api.onrender.com',
      enviar,
      esperar,
    )
    expect(despierta.status).toBe(200)
    expect(enviar).toHaveBeenCalledTimes(2)

    // Sigue hibernada: error con el formato de la API y un mensaje que dice qué pasa.
    const siempre = vi.fn().mockImplementation(async () => hibernada())
    const dormida = await reenviarAlBackend(
      new Request('https://s.dev/api/v1/health'),
      'https://api.onrender.com',
      siempre,
      esperar,
    )
    expect(siempre).toHaveBeenCalledTimes(3)
    expect(dormida.status).toBe(502)
    expect(dormida.headers.get('content-type')).toBe('application/json')
    const cuerpo = (await dormida.json()) as { error: { codigo: string; mensaje: string } }
    expect(cuerpo.error.codigo).toBe('api_no_disponible')
    expect(cuerpo.error.mensaje).toMatch(/despertando/)
  })
})
