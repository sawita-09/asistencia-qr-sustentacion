import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  CLAVE_ACTIVIDAD_COMPARTIDA,
  debeEnviarActividad,
  INACTIVIDAD_MAXIMA_MS,
  inicioDeActividad,
  INTERVALO_ENVIO_MS,
  limpiarActividadCompartida,
  useActividadHumana,
  vencidaPorInactividad,
} from './actividad'

const SIETE_DIAS_MS = 7 * 24 * 60 * 60_000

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

  test('el reloj arranca desde lo confirmado por el servidor o por otra pestaña, nunca en el futuro', () => {
    const ahora = Date.parse('2026-10-19T15:00:00Z')
    expect(inicioDeActividad(null, null, ahora)).toBe(ahora)
    // El servidor dice que vence a las 15:30: la última actividad fue a las 14:30.
    expect(inicioDeActividad('2026-10-19T15:30:00Z', null, ahora)).toBe(
      Date.parse('2026-10-19T14:30:00Z'),
    )
    // Otra pestaña tuvo actividad más reciente que la que conoce el servidor.
    expect(
      inicioDeActividad('2026-10-19T15:30:00Z', Date.parse('2026-10-19T14:50:00Z'), ahora),
    ).toBe(Date.parse('2026-10-19T14:50:00Z'))
    // Un valor compartido viejo no gana al del servidor.
    expect(
      inicioDeActividad('2026-10-19T15:30:00Z', Date.parse('2026-10-19T10:00:00Z'), ahora),
    ).toBe(Date.parse('2026-10-19T14:30:00Z'))
    // Nada del futuro ni valores inválidos.
    expect(inicioDeActividad('no-es-fecha', ahora + 5_000, ahora)).toBe(ahora)
  })

  test('con el plazo que informa el servidor (7 días para la familia, N-167)', () => {
    const ahora = Date.parse('2026-10-19T15:00:00Z')
    expect(vencidaPorInactividad(0, INACTIVIDAD_MAXIMA_MS + 1, SIETE_DIAS_MS)).toBe(false)
    expect(vencidaPorInactividad(0, SIETE_DIAS_MS + 1, SIETE_DIAS_MS)).toBe(true)
    // Vence dentro de 6 días y 23 horas: la última actividad fue hace una hora.
    expect(inicioDeActividad('2026-10-26T14:00:00Z', null, ahora, SIETE_DIAS_MS)).toBe(
      Date.parse('2026-10-19T14:00:00Z'),
    )
  })
})

describe('useActividadHumana', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    limpiarActividadCompartida()
  })
  afterEach(() => {
    vi.useRealTimers()
    limpiarActividadCompartida()
  })

  function montar(
    opciones: { venceEn?: string | null; alVencer?: () => void; plazoMs?: number } = {},
  ) {
    const enviarActividad = vi.fn(async () => undefined)
    const alVencer = opciones.alVencer ?? vi.fn()
    renderHook(() =>
      useActividadHumana({
        activo: true,
        venceEn: opciones.venceEn,
        plazoMs: opciones.plazoMs,
        enviarActividad,
        alVencer,
      }),
    )
    return { enviarActividad, alVencer }
  }

  test('una tecla o clic renueva la sesión, con un envío por minuto', () => {
    const { enviarActividad } = montar()

    act(() => {
      vi.advanceTimersByTime(INTERVALO_ENVIO_MS)
      window.dispatchEvent(new KeyboardEvent('keydown'))
      window.dispatchEvent(new KeyboardEvent('keydown'))
    })

    expect(enviarActividad).toHaveBeenCalledTimes(1)
  })

  test('sin actividad humana durante más de una hora, cierra la sesión', () => {
    const { alVencer } = montar()

    act(() => {
      vi.advanceTimersByTime(INACTIVIDAD_MAXIMA_MS + 30_000)
    })

    expect(alVencer).toHaveBeenCalled()
  })

  test('con actividad reciente no se cierra', () => {
    const { alVencer } = montar()

    act(() => {
      vi.advanceTimersByTime(INACTIVIDAD_MAXIMA_MS - 60_000)
      window.dispatchEvent(new PointerEvent('pointerdown'))
      vi.advanceTimersByTime(120_000)
    })

    expect(alVencer).not.toHaveBeenCalled()
  })

  test('la actividad de otra pestaña también mantiene viva esta', () => {
    const { alVencer } = montar()

    act(() => {
      vi.advanceTimersByTime(INACTIVIDAD_MAXIMA_MS - 60_000)
      // Otra pestaña escribió su última actividad en localStorage.
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: CLAVE_ACTIVIDAD_COMPARTIDA,
          newValue: String(Date.now()),
        }),
      )
      vi.advanceTimersByTime(120_000)
    })

    expect(alVencer).not.toHaveBeenCalled()
  })

  test('la actividad propia se comparte con las demás pestañas', () => {
    montar()

    act(() => {
      vi.advanceTimersByTime(5_000)
      window.dispatchEvent(new KeyboardEvent('keydown'))
    })

    expect(window.localStorage.getItem(CLAVE_ACTIVIDAD_COMPARTIDA)).toBe(String(Date.now()))
  })

  test('al cargar respeta el vencimiento del servidor: si ya pasó, cierra de inmediato', () => {
    const alVencer = vi.fn()
    vi.setSystemTime(Date.parse('2026-10-19T15:00:00Z'))

    montar({ venceEn: '2026-10-19T14:59:00Z', alVencer })

    expect(alVencer).toHaveBeenCalled()
  })

  test('al cargar con vencimiento cercano, vence en ese momento y no una hora después', () => {
    const alVencer = vi.fn()
    vi.setSystemTime(Date.parse('2026-10-19T15:00:00Z'))

    montar({ venceEn: '2026-10-19T15:05:00Z', alVencer })
    act(() => {
      vi.advanceTimersByTime(4 * 60_000)
    })
    expect(alVencer).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(2 * 60_000)
    })

    expect(alVencer).toHaveBeenCalled()
  })

  test('una cuenta solo de familia no se cierra a la hora, sino a los 7 días (N-143, N-167)', () => {
    const { alVencer } = montar({ plazoMs: SIETE_DIAS_MS })
    act(() => {
      vi.advanceTimersByTime(INACTIVIDAD_MAXIMA_MS + 60_000)
    })
    expect(alVencer).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(SIETE_DIAS_MS)
    })
    expect(alVencer).toHaveBeenCalled()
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
