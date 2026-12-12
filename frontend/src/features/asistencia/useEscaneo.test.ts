import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ErrorApi } from '../../services/api'
import { servicioAsistencia } from '../../services/asistencia'
import { servicioOperaciones } from '../../services/operaciones'
import type { ResultadoAsistencia } from '../../types/asistencia'
import { leerCola, leerRechazadas } from './colaEscaner'
import { MENSAJE_PENDIENTE, useEscaneo } from './useEscaneo'

const TOKEN = 'ABCDEFGHIJKLMNOPQRSTUVWXY'
const CUENTA = 'cuenta-1'
const OK = { resultado: 'CONFIRMADO', hecho: { tipo: 'INGRESO' } } as unknown as ResultadoAsistencia
const red = () => new ErrorApi({ tipo: 'red', codigo: 'sin_conexion', mensaje: 'Sin red' })

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  enLinea(true)
})

function enLinea(valor: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: valor, configurable: true })
}
const sinConfirmar = () =>
  vi
    .spyOn(servicioOperaciones, 'consultar')
    .mockResolvedValue({ confirmada: false, resultado: null })

describe('useEscaneo', () => {
  test('sin modo elegido no envía nada (RF-ASI-01)', () => {
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr')
    const { result } = renderHook(() => useEscaneo(null, CUENTA))
    expect(result.current.escanear(TOKEN)).toBe(false)
    expect(ingreso).not.toHaveBeenCalled()
  })

  test('cada escaneo lleva su operation_id y el modo decide ingreso o salida', async () => {
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr').mockResolvedValue(OK)
    const salida = vi.spyOn(servicioAsistencia, 'salidaQr').mockResolvedValue(OK)
    const { result, rerender } = renderHook(({ modo }) => useEscaneo(modo, CUENTA), {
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
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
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
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    expect(result.current.escaneos[0]!.estado).toEqual({
      fase: 'rechazado',
      mensaje: 'Fuera de ventana.',
    })
    expect(consultar).not.toHaveBeenCalled()
  })

  test('sin respuesta del servidor la lectura queda pendiente en el equipo, nunca registrada (N-195)', async () => {
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr').mockRejectedValueOnce(red())
    sinConfirmar()
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))

    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    expect(result.current.escaneos[0]!.estado).toEqual({
      fase: 'pendiente',
      mensaje: MENSAJE_PENDIENTE,
    })
    expect(result.current.pendientes).toBe(1)
    const [guardada] = leerCola(CUENTA)
    expect(guardada).toMatchObject({ id: ingreso.mock.calls[0]![0], token: TOKEN, modo: 'INGRESO' })
    expect(Number.isNaN(Date.parse(guardada!.hora))).toBe(false)
    // El primer intento fue en línea: sin hora del dispositivo.
    expect(ingreso.mock.calls[0]![2]).toBeUndefined()
  })

  test('al volver la red se envía con la misma clave y la hora del dispositivo, y sale de la cola', async () => {
    const ingreso = vi
      .spyOn(servicioAsistencia, 'ingresoQr')
      .mockRejectedValueOnce(red())
      .mockResolvedValueOnce(OK)
    sinConfirmar()
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    const hora = leerCola(CUENTA)[0]!.hora

    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    expect(ingreso).toHaveBeenCalledTimes(2)
    expect(ingreso.mock.calls[1]).toEqual([ingreso.mock.calls[0]![0], TOKEN, hora])
    expect(result.current.escaneos[0]!.estado.fase).toBe('ok')
    expect(leerCola(CUENTA)).toEqual([])
    expect(result.current.pendientes).toBe(0)
  })

  test('sin conexión no intenta enviar: encola de inmediato para no frenar la fila', async () => {
    enLinea(false)
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr')
    const consultar = vi.spyOn(servicioOperaciones, 'consultar')
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
      result.current.escanear('OTRO' + TOKEN, 9_000)
    })
    expect(ingreso).not.toHaveBeenCalled()
    expect(consultar).not.toHaveBeenCalled()
    expect(leerCola(CUENTA).map((e) => e.token)).toEqual([TOKEN, 'OTRO' + TOKEN])
  })

  test('la cola se envía en orden y se detiene si la red vuelve a fallar', async () => {
    enLinea(false)
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr')
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
    await act(async () => {
      result.current.escanear('A' + TOKEN, 1_000)
      result.current.escanear('B' + TOKEN, 9_000)
      result.current.escanear('C' + TOKEN, 19_000)
    })
    enLinea(true)
    ingreso.mockResolvedValueOnce(OK).mockRejectedValueOnce(red())
    await act(async () => {
      await result.current.enviarAhora()
    })
    expect(ingreso.mock.calls.map((c) => c[1])).toEqual(['A' + TOKEN, 'B' + TOKEN])
    expect(leerCola(CUENTA).map((e) => e.token)).toEqual(['B' + TOKEN, 'C' + TOKEN])
  })

  test('un rechazo al sincronizar es definitivo: se muestra y sale de la cola', async () => {
    enLinea(false)
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr')
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    enLinea(true)
    ingreso.mockRejectedValueOnce(
      new ErrorApi({
        tipo: 'http',
        estado: 422,
        codigo: 'hora_no_creible',
        mensaje: 'Hora no creíble.',
      }),
    )
    await act(async () => {
      await result.current.enviarAhora()
    })
    expect(result.current.escaneos[0]!.estado).toEqual({
      fase: 'rechazado',
      mensaje: 'Hora no creíble.',
    })
    expect(leerCola(CUENTA)).toEqual([])
    // No se pierde: queda anotada en el equipo con el motivo, también si se recarga la página.
    expect(result.current.rechazadas).toHaveLength(1)
    expect(leerRechazadas(CUENTA)[0]).toMatchObject({
      token: TOKEN,
      modo: 'INGRESO',
      mensaje: 'Hora no creíble.',
    })
    const otra = renderHook(() => useEscaneo('INGRESO', CUENTA))
    expect(otra.result.current.rechazadas).toHaveLength(1)
  })

  test('una lectura rechazada se puede reintentar con su misma clave o descartar', async () => {
    enLinea(false)
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr')
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    const clave = leerCola(CUENTA)[0]!.id
    enLinea(true)
    ingreso.mockRejectedValueOnce(
      new ErrorApi({ tipo: 'http', estado: 409, codigo: 'bloqueado', mensaje: 'Bloqueado.' }),
    )
    await act(async () => {
      await result.current.enviarAhora()
    })
    expect(result.current.rechazadas).toHaveLength(1)

    ingreso.mockResolvedValueOnce(OK)
    await act(async () => {
      result.current.reintentarRechazo(clave)
    })
    expect(ingreso).toHaveBeenLastCalledWith(clave, TOKEN, expect.any(String))
    expect(result.current.rechazadas).toEqual([])
    expect(leerCola(CUENTA)).toEqual([])
    expect(result.current.escaneos[0]!.estado).toEqual({ fase: 'ok', resultado: OK })
  })

  test('si la sesión venció, la cola se conserva para enviarla al volver a ingresar', async () => {
    enLinea(false)
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr')
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    enLinea(true)
    // Un 401 por el token vencido (aunque el código no sea uno de sesión) tampoco es un rechazo.
    ingreso.mockRejectedValueOnce(
      new ErrorApi({
        tipo: 'http',
        estado: 401,
        codigo: 'token_invalido',
        mensaje: 'Token vencido.',
      }),
    )
    await act(async () => {
      await result.current.enviarAhora()
    })
    expect(result.current.escaneos[0]!.estado.fase).toBe('pendiente')
    expect(leerCola(CUENTA)).toHaveLength(1)
  })

  test('al abrir el escáner se ve lo pendiente de esta cuenta y vence lo de otro día; otra cuenta no lo envía', async () => {
    enLinea(false)
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())
    localStorage.setItem(
      `escaner.cola.${CUENTA}`,
      JSON.stringify([
        {
          id: 'op-viejo',
          token: 'V' + TOKEN,
          modo: 'INGRESO',
          hora: '2020-03-02T12:00:00.000Z',
          fecha: '2020-03-02',
        },
        { id: 'op-hoy', token: TOKEN, modo: 'INGRESO', hora: new Date().toISOString(), fecha: hoy },
      ]),
    )
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
    expect(result.current.pendientes).toBe(1)
    expect(result.current.escaneos[0]!.estado.fase).toBe('pendiente')
    expect(result.current.vencidos.map((e) => e.id)).toEqual(['op-viejo'])
    act(() => result.current.descartarVencido('op-viejo'))
    expect(result.current.vencidos).toEqual([])
    expect(leerCola(CUENTA).map((e) => e.id)).toEqual(['op-hoy'])

    const otra = renderHook(() => useEscaneo('INGRESO', 'cuenta-2'))
    expect(otra.result.current.pendientes).toBe(0)
    expect(otra.result.current.otrasCuentas).toBe(1)
  })

  test('un fallo no previsto del cliente tampoco se muestra como rechazo: queda pendiente', async () => {
    vi.spyOn(servicioAsistencia, 'ingresoQr').mockRejectedValue(new TypeError('respuesta ilegible'))
    const consultar = sinConfirmar()
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    expect(consultar).toHaveBeenCalledTimes(1)
    expect(result.current.escaneos[0]!.estado.fase).toBe('pendiente')
  })

  test('sin red pero confirmado en el servidor, se muestra el resultado confirmado', async () => {
    vi.spyOn(servicioAsistencia, 'ingresoQr').mockRejectedValue(red())
    vi.spyOn(servicioOperaciones, 'consultar').mockResolvedValue({
      confirmada: true,
      resultado: OK as unknown as Record<string, unknown>,
    })
    const { result } = renderHook(() => useEscaneo('INGRESO', CUENTA))
    await act(async () => {
      result.current.escanear(TOKEN, 1_000)
    })
    expect(result.current.escaneos[0]!.estado.fase).toBe('ok')
  })
})
