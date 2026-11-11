import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { supabase } from '../../lib/supabase'
import { ConfirmarCorreoPage } from './ConfirmarCorreoPage'

const ENLACE = '/confirmar-correo?token_hash=abcdefghijklmnopqrstuvwx&type=email_change'

function abrir(url: string) {
  window.history.replaceState(null, '', url)
  return render(
    <MemoryRouter>
      <ConfirmarCorreoPage />
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('ConfirmarCorreoPage (N-213)', () => {
  test('el primer enlace confirma un correo y pide abrir el otro', async () => {
    const verificar = vi
      .spyOn(supabase.auth, 'verifyOtp')
      .mockResolvedValue({ data: { user: null, session: null }, error: null } as never)
    abrir(ENLACE)

    expect(
      await screen.findByText(/abre también el enlace que llegó al otro correo/),
    ).toBeInTheDocument()
    expect(verificar).toHaveBeenCalledWith({
      token_hash: 'abcdefghijklmnopqrstuvwx',
      type: 'email_change',
    })
    // El código sale de la barra de direcciones.
    expect(window.location.search).toBe('')
  })

  test('el segundo completa el cambio y cierra la sesión que abrió Auth', async () => {
    vi.spyOn(supabase.auth, 'verifyOtp').mockResolvedValue({
      data: { user: {}, session: { access_token: 'x' } },
      error: null,
    } as never)
    const salir = vi.spyOn(supabase.auth, 'signOut').mockResolvedValue({ error: null })
    abrir(ENLACE)

    expect(await screen.findByText(/tu correo cambió/)).toBeInTheDocument()
    expect(salir).toHaveBeenCalledWith({ scope: 'local' })
  })

  test('un enlace vencido o sin código lo dice sin detalles técnicos', async () => {
    vi.spyOn(supabase.auth, 'verifyOtp').mockResolvedValue({
      data: { user: null, session: null },
      error: { code: 'otp_expired' },
    } as never)
    const { unmount } = abrir(ENLACE)
    expect(
      await screen.findByText(/El enlace venció, ya se usó o no es válido/),
    ).toBeInTheDocument()
    unmount()

    abrir('/confirmar-correo')
    expect(await screen.findByText(/Abre esta página desde el enlace/)).toBeInTheDocument()
  })
})
