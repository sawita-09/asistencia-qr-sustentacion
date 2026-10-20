import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ErrorApi } from '../services/api'
import { servicioOperaciones } from '../services/operaciones'
import { MENSAJE_NO_CONFIRMADO, useComando } from './useComando'

const errorDeRed = () => new ErrorApi({ tipo: 'red', codigo: 'sin_conexion', mensaje: 'Sin red' })

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useComando', () => {
  test('reutiliza el mismo operation_id al reintentar el mismo intento', async () => {
    const ejecutar = vi
      .fn<(id: string, entrada: string) => Promise<string>>()
      .mockRejectedValueOnce(
        new ErrorApi({ tipo: 'http', estado: 422, codigo: 'datos_invalidos', mensaje: 'Revisa' }),
      )
      .mockResolvedValueOnce('ok')
    const { result } = renderHook(() => useComando(ejecutar))

    await act(async () => {
      await result.current.enviar('a')
    })
    await act(async () => {
      await result.current.enviar('a')
    })

    expect(ejecutar.mock.calls[0]![0]).toBe(ejecutar.mock.calls[1]![0])
  })

  test('reiniciar empieza un intento nuevo con otro operation_id', async () => {
    const ejecutar = vi.fn(async (_id: string, _entrada: string) => 'ok')
    const { result } = renderHook(() => useComando(ejecutar))

    await act(async () => {
      await result.current.enviar('a')
    })
    act(() => result.current.reiniciar())
    await act(async () => {
      await result.current.enviar('a')
    })

    expect(ejecutar.mock.calls[0]![0]).not.toBe(ejecutar.mock.calls[1]![0])
  })

  test('un rechazo definitivo muestra el mensaje del servidor sin consultar', async () => {
    const consultar = vi.spyOn(servicioOperaciones, 'consultar')
    const { result } = renderHook(() =>
      useComando(async () => {
        throw new ErrorApi({
          tipo: 'http',
          estado: 409,
          codigo: 'correo_en_uso',
          mensaje: 'Ya existe una cuenta con ese correo.',
        })
      }),
    )

    let resultado: unknown
    await act(async () => {
      resultado = await result.current.enviar('a')
    })

    expect(resultado).toBeNull()
    expect(result.current.estado).toMatchObject({
      fase: 'error',
      mensaje: 'Ya existe una cuenta con ese correo.',
      incierto: false,
    })
    expect(result.current.pendiente).toBe(false)
    expect(consultar).not.toHaveBeenCalled()
  })

  test('si la red falla pero la operación se confirmó, devuelve su resultado', async () => {
    vi.spyOn(servicioOperaciones, 'consultar').mockResolvedValue({
      confirmada: true,
      resultado: { id: 'x' },
    })
    const { result } = renderHook(() =>
      useComando(async () => {
        throw errorDeRed()
      }),
    )

    let resultado: unknown
    await act(async () => {
      resultado = await result.current.enviar('a')
    })

    expect(resultado).toEqual({ id: 'x' })
    expect(result.current.estado.fase).toBe('inactivo')
  })

  test('si la red falla y aún no hay resultado confirmado, el intento sigue incierto', async () => {
    // Que no haya resultado no demuestra que no se guardó: puede seguir en curso.
    vi.spyOn(servicioOperaciones, 'consultar').mockResolvedValue({
      confirmada: false,
      resultado: null,
    })
    const { result } = renderHook(() =>
      useComando(async () => {
        throw errorDeRed()
      }),
    )

    await act(async () => {
      await result.current.enviar('a')
    })

    expect(result.current.estado).toMatchObject({ mensaje: MENSAJE_NO_CONFIRMADO, incierto: true })
    expect(result.current.pendiente).toBe(true)
  })

  test('un 5xx del servidor queda incierto, sin culpar a la conexión y con su seguimiento', async () => {
    vi.spyOn(servicioOperaciones, 'consultar').mockResolvedValue({
      confirmada: false,
      resultado: null,
    })
    const { result } = renderHook(() =>
      useComando(async () => {
        throw new ErrorApi({
          tipo: 'http',
          estado: 502,
          codigo: 'error_invitacion',
          mensaje: 'No se pudo enviar la invitación. Intenta nuevamente.',
          requestId: 'req-123',
        })
      }),
    )

    await act(async () => {
      await result.current.enviar('a')
    })

    expect(result.current.estado).toMatchObject({ fase: 'error', incierto: true })
    const mensaje = result.current.estado.fase === 'error' ? result.current.estado.mensaje : ''
    expect(mensaje).toContain('No se pudo enviar la invitación.')
    expect(mensaje).toContain('req-123')
    expect(mensaje).not.toContain('conexión')
    expect(result.current.pendiente).toBe(true)
  })

  test('un rechazo de Auth garantizado por el servidor es definitivo aunque sea 5xx', async () => {
    const consultar = vi.spyOn(servicioOperaciones, 'consultar')
    const { result } = renderHook(() =>
      useComando(async () => {
        throw new ErrorApi({
          tipo: 'http',
          estado: 502,
          codigo: 'invitacion_rechazada',
          mensaje: 'El servicio de cuentas rechazó la invitación y no se creó ninguna cuenta.',
        })
      }),
    )

    await act(async () => {
      await result.current.enviar('a')
    })

    expect(result.current.estado).toMatchObject({ fase: 'error', incierto: false })
    expect(result.current.pendiente).toBe(false)
    expect(consultar).not.toHaveBeenCalled()
  })

  test('si tampoco se puede consultar, el resultado queda incierto', async () => {
    vi.spyOn(servicioOperaciones, 'consultar').mockRejectedValue(errorDeRed())
    const { result } = renderHook(() =>
      useComando(async () => {
        throw errorDeRed()
      }),
    )

    await act(async () => {
      await result.current.enviar('a')
    })

    expect(result.current.estado).toMatchObject({ mensaje: MENSAJE_NO_CONFIRMADO, incierto: true })
  })

  test('tras un resultado incierto, el reintento conserva el mismo operation_id', async () => {
    vi.spyOn(servicioOperaciones, 'consultar').mockResolvedValue({
      confirmada: false,
      resultado: null,
    })
    const ejecutar = vi
      .fn<(id: string, entrada: string) => Promise<string>>()
      .mockRejectedValueOnce(errorDeRed())
      .mockResolvedValueOnce('ok')
    const { result } = renderHook(() => useComando(ejecutar))

    await act(async () => {
      await result.current.enviar('a')
    })
    await act(async () => {
      await result.current.enviar('a')
    })

    expect(ejecutar.mock.calls[0]![0]).toBe(ejecutar.mock.calls[1]![0])
    expect(result.current.estado.fase).toBe('inactivo')
  })

  test('no envía dos veces a la vez ni reinicia mientras hay un envío en curso', async () => {
    let resolver: (valor: string) => void = () => {}
    const ejecutar = vi.fn(
      (_id: string, _entrada: string) =>
        new Promise<string>((res) => {
          resolver = res
        }),
    )
    const { result } = renderHook(() => useComando(ejecutar))

    let primero: Promise<string | null> = Promise.resolve(null)
    act(() => {
      primero = result.current.enviar('a')
    })
    let segundo: string | null = 'sin-ejecutar'
    await act(async () => {
      segundo = await result.current.enviar('b')
    })
    act(() => result.current.reiniciar())
    expect(result.current.ocupado).toBe(true)

    await act(async () => {
      resolver('ok')
      await primero
    })

    expect(ejecutar).toHaveBeenCalledTimes(1)
    expect(segundo).toBeNull()
    expect(result.current.estado.fase).toBe('inactivo')
  })
})
