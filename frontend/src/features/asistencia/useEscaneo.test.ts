import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ErrorApi } from '../../services/api'
import { servicioAsistencia } from '../../services/asistencia'
import { servicioOperaciones } from '../../services/operaciones'
import type { ResultadoAsistencia } from '../../types/asistencia'
import { MENSAJE_INCIERTO, useEscaneo } from './useEscaneo'

const TOKEN = 'ABCDEFGHIJKLMNOPQRSTUVWXY'
const OK = { resultado: 'CONFIRMADO', hecho: { tipo: 'INGRESO' } } as unknown as ResultadoAsistencia
const red = () => new ErrorApi({ tipo: 'red', codigo: 'sin_conexion', mensaje: 'Sin red' })

afterEach(() => vi.restoreAllMocks())

describe('useEscaneo', () => {
  test('sin modo elegido no envía nada (RF-ASI-01)', () => {
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr')
    const { result } = renderHook(() => useEscaneo(null))
    expect(result.current.escanear(TOKEN)).toBe(false)
    expect(ingreso).not.toHaveBeenCalled()
  })

  test('cada escaneo lleva su operation_id y el modo decide ingreso o salida', async () => {
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr').mockResolvedValue(OK)
    const salida = vi.spyOn(servicioAsistencia, 'salidaQr').mockResolvedValue(OK)
    const { result, rerender } = renderHook(({ modo }) => useEscaneo(modo), {
      initialProps: { modo: 'INGRESO' as const },
    })

    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    rerender({ modo: 'SALIDA' as never })
    await act(async () => {
      result.current.escanear('OTRO' + TOKEN, 2_000)
    })

    expect(ingreso).toHaveBeenCalledTimes(1)
    expect(salida).toHaveBeenCalledTimes(1)
    expect(ingreso.mock.calls[0]![0]).not.toBe(salida.mock.calls[0]![0])
    expect(result.current.escaneos[0]!.estado.fase).toBe('ok')
  })

  test('el mismo carnet en pocos segundos no se reenvía (ráfaga de la cámara)', async () => {
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr').mockResolvedValue(OK)
    const { result } = renderHook(() => useEscaneo('INGRESO'))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
      result.current.escanear(TOKEN, 1_500)
    })
    expect(ingreso).toHaveBeenCalledTimes(1)
  })

  test('un rechazo de negocio se muestra como rechazado, sin consultar', async () => {
    vi.spyOn(servicioAsistencia, 'ingresoQr').mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 409,
        codigo: 'fuera_de_ventana',
        mensaje: 'Fuera de ventana.',
      }),
    )
    const consultar = vi.spyOn(servicioOperaciones, 'consultar')
    const { result } = renderHook(() => useEscaneo('INGRESO'))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    expect(result.current.escaneos[0]!.estado).toEqual({
      fase: 'rechazado',
      mensaje: 'Fuera de ventana.',
    })
    expect(consultar).not.toHaveBeenCalled()
  })

  test('sin red y sin confirmación queda incierto; el reintento usa la misma clave (RF-ASI-05)', async () => {
    const ingreso = vi
      .spyOn(servicioAsistencia, 'ingresoQr')
      .mockRejectedValueOnce(red())
      .mockResolvedValueOnce(OK)
    vi.spyOn(servicioOperaciones, 'consultar').mockResolvedValue({
      confirmada: false,
      resultado: null,
    })
    const { result } = renderHook(() => useEscaneo('INGRESO'))

    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    expect(result.current.escaneos[0]!.estado).toEqual({
      fase: 'incierto',
      mensaje: MENSAJE_INCIERTO,
    })

    await act(async () => {
      result.current.reintentar(result.current.escaneos[0]!.id)
    })
    expect(result.current.escaneos[0]!.estado.fase).toBe('ok')
    expect(ingreso.mock.calls[0]![0]).toBe(ingreso.mock.calls[1]![0])
  })

  test('un fallo no previsto del cliente no se muestra como rechazo: se consulta y queda incierto', async () => {
    vi.spyOn(servicioAsistencia, 'ingresoQr').mockRejectedValue(new TypeError('respuesta ilegible'))
    const consultar = vi.spyOn(servicioOperaciones, 'consultar').mockResolvedValue({
      confirmada: false,
      resultado: null,
    })
    const { result } = renderHook(() => useEscaneo('INGRESO'))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    expect(consultar).toHaveBeenCalledTimes(1)
    expect(result.current.escaneos[0]!.estado).toEqual({
      fase: 'incierto',
      mensaje: MENSAJE_INCIERTO,
    })
  })

  test('sin red pero confirmado en el servidor, se muestra el resultado confirmado', async () => {
    vi.spyOn(servicioAsistencia, 'ingresoQr').mockRejectedValue(red())
    vi.spyOn(servicioOperaciones, 'consultar').mockResolvedValue({
      confirmada: true,
      resultado: OK as unknown as Record<string, unknown>,
    })
    const { result } = renderHook(() => useEscaneo('INGRESO'))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    expect(result.current.escaneos[0]!.estado.fase).toBe('ok')
  })
})
