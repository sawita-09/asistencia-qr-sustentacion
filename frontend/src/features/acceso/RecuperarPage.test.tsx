import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { supabase } from '../../lib/supabase'
import { RecuperarPage } from './RecuperarPage'

function renderizar() {
  render(
    <MemoryRouter>
      <RecuperarPage />
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('RecuperarPage', () => {
  test('no envía nada si el correo no tiene formato válido', async () => {
    const enviar = vi.spyOn(supabase.auth, 'resetPasswordForEmail')
    renderizar()

    await userEvent.type(screen.getByLabelText('Correo electrónico'), 'akjkdsd')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Escribe un correo válido')
    expect(enviar).not.toHaveBeenCalled()
  })

  test('con un correo válido responde lo mismo exista o no la cuenta', async () => {
    const enviar = vi
      .spyOn(supabase.auth, 'resetPasswordForEmail')
      .mockResolvedValue({ data: {}, error: null })
    renderizar()

    await userEvent.type(screen.getByLabelText('Correo electrónico'), 'nadie@prueba.pe')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Si el correo pertenece a una cuenta',
    )
    expect(enviar).toHaveBeenCalledWith('nadie@prueba.pe', expect.objectContaining({}))
  })
})
