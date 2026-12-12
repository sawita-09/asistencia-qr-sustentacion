import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ErrorApi } from '../../services/api'
import { servicioAsistencia } from '../../services/asistencia'
import type { ResultadoAsistencia } from '../../types/asistencia'
import { encolar, fechaEscolar, leerCola, leerRechazadas } from './colaEscaner'
import { usePendientesEscaner } from './usePendientesEscaner'

const CUENTA = 'cuenta-1'
const OK = { resultado: 'CONFIRMADO', hecho: { tipo: 'INGRESO' } } as unknown as ResultadoAsistencia

function enLinea(valor: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: valor, configurable: true })
}

function lectura(id: string, token: string) {
  const hora = new Date().toISOString()
  encolar(CUENTA, { id, token, modo: 'INGRESO', hora, fecha: fechaEscolar(new Date(hora)) })
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  enLinea(true)
})

describe('usePendientesEscaner (la cola se envía desde cualquier pantalla)', () => {
  test('cuenta lo pendiente y lo envía al volver la red, sin el escáner abierto', async () => {
    enLinea(false)
    lectura('op-1', 'A'.repeat(25))
    lectura('op-2', 'B'.repeat(25))
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr').mockResolvedValue(OK)
    const { result } = renderHook(() => usePendientesEscaner(CUENTA))
    expect(result.current).toEqual({ porEnviar: 2, rechazadas: 0 })
    expect(ingreso).not.toHaveBeenCalled()

    enLinea(true)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })

    await waitFor(() => expect(result.current).toEqual({ porEnviar: 0, rechazadas: 0 }))
    expect(ingreso).toHaveBeenCalledTimes(2)
    expect(ingreso.mock.calls[0]![0]).toBe('op-1')
    expect(leerCola(CUENTA)).toEqual([])
  })

  test('al abrir con red envía lo que quedó de antes; un rechazo queda contado, no perdido', async () => {
    lectura('op-1', 'A'.repeat(25))
    vi.spyOn(servicioAsistencia, 'ingresoQr').mockRejectedValue(
      new ErrorApi({ tipo: 'http', estado: 422, codigo: 'hora_no_creible', mensaje: 'Hora.' }),
    )
    const { result } = renderHook(() => usePendientesEscaner(CUENTA))

    await waitFor(() => expect(result.current).toEqual({ porEnviar: 0, rechazadas: 1 }))
    expect(leerRechazadas(CUENTA)[0]).toMatchObject({ id: 'op-1', mensaje: 'Hora.' })
  })

  test('sin red no intenta enviar y conserva la cola', () => {
    enLinea(false)
    lectura('op-1', 'A'.repeat(25))
    const ingreso = vi.spyOn(servicioAsistencia, 'ingresoQr')
    const { result } = renderHook(() => usePendientesEscaner(CUENTA))
    expect(result.current.porEnviar).toBe(1)
    expect(ingreso).not.toHaveBeenCalled()
    expect(leerCola(CUENTA)).toHaveLength(1)
  })
})
