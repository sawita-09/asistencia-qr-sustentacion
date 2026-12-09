import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { ErrorApi } from '../services/api'

import { useConsulta } from './useConsulta'

const MINUTO = 60_000

function visibilidad(estado: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => estado })
  document.dispatchEvent(new Event('visibilitychange'))
}

function enLinea(valor: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => valor })
}

/** Deja que se resuelvan las promesas pendientes sin mover el reloj. */
const asentar = () => act(async () => void (await Promise.resolve()))
const avanzar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

describe('useConsulta · refresco automático (W21)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    visibilidad('visible')
    enLinea(true)
  })
  afterEach(() => {
    vi.useRealTimers()
    visibilidad('visible')
    enLinea(true)
  })

  test('sin la opción, no vuelve a pedir', async () => {
    const cargar = vi.fn().mockResolvedValue(1)
    renderHook(() => useConsulta('a', cargar))
    await asentar()
    await avanzar(5 * MINUTO)
    expect(cargar).toHaveBeenCalledTimes(1)
  })

  test('refresca en silencio: cambia los datos sin pasar por «cargando»', async () => {
    const cargar = vi.fn().mockResolvedValueOnce(1).mockResolvedValue(2)
    const cargando: boolean[] = []
    const { result } = renderHook(() => {
      const consulta = useConsulta('a', cargar, { refrescarCadaMs: MINUTO })
      cargando.push(consulta.cargando)
      return consulta
    })
    await asentar()
    expect(result.current.datos).toBe(1)
    const hasta = cargando.length

    await avanzar(MINUTO)

    expect(cargar).toHaveBeenCalledTimes(2)
    expect(result.current.datos).toBe(2)
    expect(cargando.slice(hasta)).not.toContain(true)
  })

  test('un fallo del refresco no borra los datos ni muestra error', async () => {
    const cargar = vi
      .fn()
      .mockResolvedValueOnce(1)
      .mockRejectedValue(new ErrorApi({ tipo: 'red', codigo: 'red', mensaje: 'Sin red' }))
    const { result } = renderHook(() => useConsulta('a', cargar, { refrescarCadaMs: MINUTO }))
    await asentar()

    await avanzar(MINUTO)

    expect(cargar).toHaveBeenCalledTimes(2)
    expect(result.current.datos).toBe(1)
    expect(result.current.error).toBeNull()
  })

  test('con la pestaña oculta o sin red no pide; al volver tras el plazo, pide enseguida', async () => {
    const cargar = vi.fn().mockResolvedValue(1)
    renderHook(() => useConsulta('a', cargar, { refrescarCadaMs: MINUTO }))
    await asentar()

    visibilidad('hidden')
    await avanzar(3 * MINUTO)
    expect(cargar).toHaveBeenCalledTimes(1)

    visibilidad('visible')
    await asentar()
    expect(cargar).toHaveBeenCalledTimes(2)

    enLinea(false)
    await avanzar(2 * MINUTO)
    expect(cargar).toHaveBeenCalledTimes(2)
  })

  test('al desmontar deja de pedir', async () => {
    const cargar = vi.fn().mockResolvedValue(1)
    const { unmount } = renderHook(() => useConsulta('a', cargar, { refrescarCadaMs: MINUTO }))
    await asentar()
    unmount()
    await avanzar(3 * MINUTO)
    expect(cargar).toHaveBeenCalledTimes(1)
  })
})

describe('useConsulta · recordar la última cifra (08-12-2026)', () => {
  afterEach(() => sessionStorage.clear())

  test('al recargar muestra la última cifra mientras llega la nueva', async () => {
    const primera = renderHook(() =>
      useConsulta('total', () => Promise.resolve(137), { recordar: 'inicio:cuenta-1' }),
    )
    await asentar()
    expect(primera.result.current.datos).toBe(137)
    primera.unmount()

    // «Recarga»: la respuesta nueva todavía no llega.
    let responder: (valor: number) => void = () => {}
    const segunda = renderHook(() =>
      useConsulta('total', () => new Promise<number>((r) => (responder = r)), {
        recordar: 'inicio:cuenta-1',
      }),
    )
    expect(segunda.result.current.cargando).toBe(true)
    expect(segunda.result.current.datos).toBe(137)
    responder(140)
    await asentar()
    expect(segunda.result.current.datos).toBe(140)
  })

  test('sin recordar, u otra cuenta, no ve nada mientras carga', async () => {
    const primera = renderHook(() =>
      useConsulta('total', () => Promise.resolve(137), { recordar: 'inicio:cuenta-1' }),
    )
    await asentar()
    primera.unmount()
    const nunca = () => new Promise<number>(() => {})
    expect(renderHook(() => useConsulta('total', nunca)).result.current.datos).toBeNull()
    expect(
      renderHook(() => useConsulta('total', nunca, { recordar: 'inicio:cuenta-2' })).result.current
        .datos,
    ).toBeNull()
  })
})
