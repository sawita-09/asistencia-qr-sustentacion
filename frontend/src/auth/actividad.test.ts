import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  debeEnviarActividad,
  INACTIVIDAD_MAXIMA_MS,
  INTERVALO_ENVIO_MS,
  useActividadHumana,
  vencidaPorInactividad,
} from './actividad'

describe('reglas puras', () => {
  test('la actividad se envía como máximo una vez por minuto', () => {
    expect(debeEnviarActividad(null, 0)).toBe(true)
    expect(debeEnviarActividad(0, INTERVALO_ENVIO_MS - 1)).toBe(false)
    expect(debeEnviarActividad(0, INTERVALO_ENVIO_MS)).toBe(true)
  })

  test('la sesión vence después de una hora exacta sin actividad', () => {
    expect(vencidaPorInactividad(0, INACTIVIDAD_MAXIMA_MS)).toBe(false)
    expect(vencidaPorInactividad(0, INACTIVIDAD_MAXIMA_MS + 1)).toBe(true)
  })
})

describe('useActividadHumana', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  test('una tecla o clic renueva la sesión, con un envío por minuto', () => {
    const enviarActividad = vi.fn(async () => undefined)
    renderHook(() => useActividadHumana({ activo: true, enviarActividad, alVencer: vi.fn() }))

    act(() => {
      vi.advanceTimersByTime(INTERVALO_ENVIO_MS)
      window.dispatchEvent(new KeyboardEvent('keydown'))
      window.dispatchEvent(new KeyboardEvent('keydown'))
    })

    expect(enviarActividad).toHaveBeenCalledTimes(1)
  })

  test('sin actividad humana durante más de una hora, cierra la sesión', () => {
    const alVencer = vi.fn()
    renderHook(() =>
      useActividadHumana({ activo: true, enviarActividad: vi.fn(async () => undefined), alVencer }),
    )

    act(() => {
      vi.advanceTimersByTime(INACTIVIDAD_MAXIMA_MS + 30_000)
    })

    expect(alVencer).toHaveBeenCalled()
  })

  test('con actividad reciente no se cierra', () => {
    const alVencer = vi.fn()
    renderHook(() =>
      useActividadHumana({ activo: true, enviarActividad: vi.fn(async () => undefined), alVencer }),
    )

    act(() => {
      vi.advanceTimersByTime(INACTIVIDAD_MAXIMA_MS - 60_000)
      window.dispatchEvent(new PointerEvent('pointerdown'))
      vi.advanceTimersByTime(120_000)
    })

    expect(alVencer).not.toHaveBeenCalled()
  })

  test('inactivo (sin sesión) no escucha eventos', () => {
    const enviarActividad = vi.fn(async () => undefined)
    renderHook(() => useActividadHumana({ activo: false, enviarActividad, alVencer: vi.fn() }))

    act(() => {
      vi.advanceTimersByTime(INTERVALO_ENVIO_MS * 2)
      window.dispatchEvent(new KeyboardEvent('keydown'))
    })

    expect(enviarActividad).not.toHaveBeenCalled()
  })
})
