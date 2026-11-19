import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { avisarApiDormida } from '../lib/arranque'
import { AvisoArranque } from './AvisoArranque'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('AvisoArranque (N-221)', () => {
  test('no aparece mientras la API responde', () => {
    render(<AvisoArranque />)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('con la API dormida ofrece «Iniciar el sistema», que abre la dirección del sitio en otra pestaña', () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 502 })))
    render(<AvisoArranque />)

    act(() => avisarApiDormida())

    expect(screen.getByRole('alert')).toHaveTextContent('El sistema se está iniciando')
    const boton = screen.getByRole('link', { name: 'Iniciar el sistema' })
    expect(boton).toHaveAttribute('href', '/api/v1/iniciar-sistema')
    expect(boton).toHaveAttribute('target', '_blank')
  })

  test('pregunta cada 5 segundos y, cuando la API responde, ofrece recargar', async () => {
    const pedir = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 502 }))
      .mockResolvedValue(new Response('{"status":"ok"}', { status: 200 }))
    vi.stubGlobal('fetch', pedir)
    render(<AvisoArranque />)
    act(() => avisarApiDormida())

    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(pedir).toHaveBeenCalledWith('/api/v1/health', { cache: 'no-store' })
    // La primera respuesta fue un 502: sigue iniciándose.
    expect(screen.getByRole('alert')).toHaveTextContent('El sistema se está iniciando')

    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(screen.getByRole('alert')).toHaveTextContent('El sistema ya respondió')
    expect(screen.getByRole('button', { name: 'Recargar la página' })).toBeInTheDocument()
    // Ya no sigue preguntando.
    const llamadas = pedir.mock.calls.length
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(pedir).toHaveBeenCalledTimes(llamadas)
  })
})
