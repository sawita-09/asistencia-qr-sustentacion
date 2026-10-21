import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { supabase } from '../../lib/supabase'
import { RecuperarPage } from './RecuperarPage'
import {
  clasificarRespuesta,
  MENSAJE_DEMASIADAS_SOLICITUDES,
  MENSAJE_SERVICIO_NO_DISPONIBLE,
} from './recuperacion'

function renderizar() {
  render(
    <MemoryRouter>
      <RecuperarPage />
    </MemoryRouter>,
  )
}

async function solicitar(correo = 'nadie@prueba.pe') {
  await userEvent.type(screen.getByLabelText('Correo electrónico'), correo)
  await userEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('clasificarRespuesta', () => {
  test('sin error, o con un rechazo 4xx distinto de 429, la respuesta es neutra', () => {
    expect(clasificarRespuesta(null)).toBe('aceptada')
    expect(clasificarRespuesta({ status: 400 })).toBe('aceptada')
    expect(clasificarRespuesta({ status: 422 })).toBe('aceptada')
  })

  test('429 es límite; sin estado, 0 o 5xx es indisponibilidad', () => {
    expect(clasificarRespuesta({ status: 429 })).toBe('limite')
    expect(clasificarRespuesta({})).toBe('no_disponible')
    expect(clasificarRespuesta({ status: 0 })).toBe('no_disponible')
    expect(clasificarRespuesta({ status: 502 })).toBe('no_disponible')
  })
})

describe('RecuperarPage', () => {
  test('no envía nada si el correo no tiene formato válido', async () => {
    const enviar = vi.spyOn(supabase.auth, 'resetPasswordForEmail')
    renderizar()

    await solicitar('akjkdsd')

    expect(screen.getByRole('alert')).toHaveTextContent('Escribe un correo válido')
    expect(enviar).not.toHaveBeenCalled()
  })

  test('con un correo válido responde lo mismo exista o no la cuenta', async () => {
    const enviar = vi
      .spyOn(supabase.auth, 'resetPasswordForEmail')
      .mockResolvedValue({ data: {}, error: null })
    renderizar()

    await solicitar()

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Si el correo pertenece a una cuenta',
    )
    expect(enviar).toHaveBeenCalledWith('nadie@prueba.pe', expect.objectContaining({}))
  })

  test('un fallo de red no se muestra como solicitud enviada (invariante 12)', async () => {
    vi.spyOn(supabase.auth, 'resetPasswordForEmail').mockResolvedValue({
      data: null,
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    })
    renderizar()

    await solicitar()

    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJE_SERVICIO_NO_DISPONIBLE)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    // El formulario sigue disponible para reintentar.
    expect(screen.getByRole('button', { name: 'Enviar enlace' })).toBeEnabled()
  })

  test('un error del servicio (5xx) tampoco se muestra como enviada', async () => {
    vi.spyOn(supabase.auth, 'resetPasswordForEmail').mockResolvedValue({
      data: null,
      error: new AuthError('Internal error', 503, 'unexpected_failure'),
    })
    renderizar()

    await solicitar()

    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJE_SERVICIO_NO_DISPONIBLE)
  })

  test('si la llamada lanza una excepción, se informa la indisponibilidad', async () => {
    vi.spyOn(supabase.auth, 'resetPasswordForEmail').mockRejectedValue(new TypeError('offline'))
    renderizar()

    await solicitar()

    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJE_SERVICIO_NO_DISPONIBLE)
    expect(screen.getByRole('button', { name: 'Enviar enlace' })).toBeEnabled()
  })

  test('el límite de solicitudes se informa como tal', async () => {
    vi.spyOn(supabase.auth, 'resetPasswordForEmail').mockResolvedValue({
      data: null,
      error: new AuthError('rate limit', 429, 'over_email_send_rate_limit'),
    })
    renderizar()

    await solicitar()

    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJE_DEMASIADAS_SOLICITUDES)
  })
})
