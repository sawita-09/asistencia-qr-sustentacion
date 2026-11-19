import { afterEach, describe, expect, test, vi } from 'vitest'

import { alDormirseLaApi } from '../lib/arranque'
import { configurarApi, ErrorApi, solicitar } from './api'

function respuestaJson(estado: number, cuerpo: unknown, cabeceras: Record<string, string> = {}) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'Content-Type': 'application/json', ...cabeceras },
  })
}

function preparar(fetchFalso: typeof fetch, token: string | null = 'token-ficticio') {
  const alTerminarSesion = vi.fn()
  configurarApi({ fetch: fetchFalso, obtenerToken: async () => token, alTerminarSesion })
  return { alTerminarSesion }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('solicitar', () => {
  test('envía el token de la sesión y devuelve el JSON', async () => {
    const fetchFalso = vi.fn<typeof fetch>(async () => respuestaJson(200, { ok: true }))
    preparar(fetchFalso)

    const datos = await solicitar<{ ok: boolean }>('GET', '/sesion/yo', {
      consulta: { limite: 10, buscar: '' },
    })

    expect(datos).toEqual({ ok: true })
    const [url, init] = fetchFalso.mock.calls[0]!
    expect(url).toBe('/api/v1/sesion/yo?limite=10')
    const cabeceras = (init?.headers ?? {}) as Record<string, string>
    expect(cabeceras.Authorization).toBe('Bearer token-ficticio')
  })

  test('una lista en la consulta se envía como parámetro repetido; los vacíos no se envían', async () => {
    const fetchFalso = vi.fn<typeof fetch>(async () => respuestaJson(200, { ok: true }))
    preparar(fetchFalso)

    await solicitar('GET', '/reportes/auditoria', {
      consulta: { tema: ['asistencia', 'movimiento'], vacia: [], sistema: true, apagado: false },
    })

    expect(fetchFalso.mock.calls[0]![0]).toBe(
      '/api/v1/reportes/auditoria?tema=asistencia&tema=movimiento&sistema=true',
    )
  })

  test('un formulario se envía tal cual, sin Content-Type JSON', async () => {
    const fetchFalso = vi.fn<typeof fetch>(async () => respuestaJson(200, { ok: true }))
    preparar(fetchFalso)
    const formulario = new FormData()
    formulario.append('aula_id', 'aula-1')

    await solicitar('POST', '/importaciones/vista-previa', { formulario })

    const [, init] = fetchFalso.mock.calls[0]!
    expect(init?.body).toBe(formulario)
    const cabeceras = (init?.headers ?? {}) as Record<string, string>
    expect(cabeceras['Content-Type']).toBeUndefined()
    expect(cabeceras.Authorization).toBe('Bearer token-ficticio')
  })

  test('204 devuelve undefined', async () => {
    preparar(vi.fn<typeof fetch>(async () => new Response(null, { status: 204 })))
    await expect(solicitar('POST', '/sesion/cerrar')).resolves.toBeUndefined()
  })

  test('normaliza el error público del backend', async () => {
    preparar(
      vi.fn<typeof fetch>(async () =>
        respuestaJson(409, {
          error: {
            codigo: 'correo_en_uso',
            mensaje: 'Ya existe una cuenta con ese correo.',
            request_id: 'r-1',
          },
        }),
      ),
    )

    const error = await solicitar('POST', '/personal', { cuerpo: {} }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ErrorApi)
    expect(error).toMatchObject({
      tipo: 'http',
      estado: 409,
      codigo: 'correo_en_uso',
      message: 'Ya existe una cuenta con ese correo.',
      requestId: 'r-1',
      resultadoIncierto: false,
    })
  })

  test('si el servidor terminó la sesión, avisa para cerrarla', async () => {
    const { alTerminarSesion } = preparar(
      vi.fn<typeof fetch>(async () =>
        respuestaJson(401, { error: { codigo: 'sesion_inactiva', mensaje: 'La sesión venció.' } }),
      ),
    )

    await expect(solicitar('GET', '/sesion/yo')).rejects.toBeInstanceOf(ErrorApi)
    expect(alTerminarSesion).toHaveBeenCalledTimes(1)
  })

  test('un 403 de permisos no cierra la sesión', async () => {
    const { alTerminarSesion } = preparar(
      vi.fn<typeof fetch>(async () =>
        respuestaJson(403, { error: { codigo: 'permiso_denegado', mensaje: 'No.' } }),
      ),
    )

    await expect(solicitar('GET', '/personal')).rejects.toBeInstanceOf(ErrorApi)
    expect(alTerminarSesion).not.toHaveBeenCalled()
  })

  test('sin red: error de tipo red con resultado incierto', async () => {
    preparar(
      vi.fn<typeof fetch>(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )

    const error = (await solicitar('POST', '/personal', { cuerpo: {} }).catch(
      (e: unknown) => e,
    )) as ErrorApi

    expect(error.tipo).toBe('red')
    expect(error.resultadoIncierto).toBe(true)
  })

  test('si vence el plazo, aborta y lo informa', async () => {
    let senalRecibida: AbortSignal | undefined
    preparar(
      vi.fn<typeof fetch>(
        (_url, init) =>
          new Promise<Response>(() => {
            senalRecibida = init?.signal ?? undefined
          }),
      ),
    )

    const error = (await solicitar('GET', '/sesion/yo', { plazoMs: 10 }).catch(
      (e: unknown) => e,
    )) as ErrorApi

    expect(error.tipo).toBe('plazo')
    expect(error.resultadoIncierto).toBe(true)
    expect(senalRecibida?.aborted).toBe(true)
  })

  test('una respuesta de error que no es JSON se informa con un mensaje genérico', async () => {
    preparar(vi.fn<typeof fetch>(async () => new Response('<html>', { status: 502 })))

    const error = (await solicitar('GET', '/personal').catch((e: unknown) => e)) as ErrorApi

    expect(error.codigo).toBe('error_desconocido')
    expect(error.message).not.toContain('<html>')
  })

  test('con la API dormida avisa para ofrecer «Iniciar el sistema»; con otro error no (N-221)', async () => {
    const oyente = vi.fn()
    const dejar = alDormirseLaApi(oyente)
    preparar(
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          respuestaJson(409, { error: { codigo: 'conflicto', mensaje: 'x', request_id: '' } }),
        )
        .mockResolvedValueOnce(
          respuestaJson(502, {
            error: { codigo: 'api_no_disponible', mensaje: 'La API no respondió.', request_id: '' },
          }),
        ),
    )

    await solicitar('GET', '/anios').catch(() => {})
    expect(oyente).not.toHaveBeenCalled()
    await solicitar('GET', '/anios').catch(() => {})
    expect(oyente).toHaveBeenCalledTimes(1)
    dejar()
  })
})
