import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ErrorApi } from '../services/api'
import { servicioOperaciones } from '../services/operaciones'
import { MENSAJE_NO_CONFIRMADO, MENSAJE_NO_GUARDADO, useComando } from './useComando'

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

  test('si la red falla y no se confirmó, indica que no se guardó', async () => {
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

    expect(result.current.estado).toMatchObject({ mensaje: MENSAJE_NO_GUARDADO, incierto: false })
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
})
