import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../../auth/contexto'
import { supabase } from '../../lib/supabase'
import { MENSAJE_CONTRASENA_GUARDADA, NuevaContrasenaPage } from './NuevaContrasenaPage'

const CODIGO = 'pkce_0123456789abcdef0123456789abcdef'

function montar(url: string, completarIngreso: ValorSesion['completarIngreso'] = vi.fn()) {
  window.history.replaceState(null, '', url)
  const valor: ValorSesion = {
    sesion: { estado: 'anonimo', aviso: null },
    ingresar: vi.fn(),
    completarIngreso,
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <StrictMode>
      <ContextoSesion.Provider value={valor}>
        <MemoryRouter>
          <NuevaContrasenaPage variante="activar" />
        </MemoryRouter>
      </ContextoSesion.Provider>
    </StrictMode>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

describe('NuevaContrasenaPage (D03: el enlace no trae la sesión)', () => {
  test('canjea el código una sola vez y lo borra de la URL', async () => {
    const canjear = vi
      .spyOn(supabase.auth, 'verifyOtp')
      .mockResolvedValue({ data: { session: {}, user: {} }, error: null } as never)
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: {} },
      error: null,
    } as never)

    montar(`/activar?token_hash=${CODIGO}&type=invite`)

    expect(await screen.findByRole('button', { name: 'Activar cuenta' })).toBeInTheDocument()
    expect(canjear).toHaveBeenCalledTimes(1)
    expect(canjear).toHaveBeenCalledWith({ token_hash: CODIGO, type: 'invite' })
    expect(window.location.search).toBe('')
    expect(window.location.pathname).toBe('/activar')
  })

  test('un código vencido muestra el aviso y no ofrece el formulario', async () => {
    vi.spyOn(supabase.auth, 'verifyOtp').mockResolvedValue({
      data: { session: null, user: null },
      error: { code: 'otp_expired' },
    } as never)
    const sesion = vi.spyOn(supabase.auth, 'getSession')

    montar(`/activar?token_hash=${CODIGO}&type=invite`)

    expect(
      await screen.findByText('El enlace venció o ya se usó. Solicita uno nuevo.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Activar cuenta' })).toBeNull()
    expect(sesion).not.toHaveBeenCalled()
  })

  test('un enlace de recuperación no sirve para activar', async () => {
    const canjear = vi.spyOn(supabase.auth, 'verifyOtp')
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: null },
      error: null,
    } as never)

    montar(`/activar?token_hash=${CODIGO}&type=recovery`)

    expect(
      await screen.findByText(/Abre esta página desde el enlace de invitación/),
    ).toBeInTheDocument()
    expect(canjear).not.toHaveBeenCalled()
  })

  test('una sesión abierta sin haber canjeado un enlace no da paso al formulario', async () => {
    const canjear = vi.spyOn(supabase.auth, 'verifyOtp')
    const sesion = vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: {} },
      error: null,
    } as never)

    montar('/activar')

    expect(
      await screen.findByText(/Abre esta página desde el enlace de invitación/),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Activar cuenta' })).toBeNull()
    expect(canjear).not.toHaveBeenCalled()
    expect(sesion).not.toHaveBeenCalled()
  })

  test('al recargar después de canjear el enlace, el formulario sigue disponible', async () => {
    vi.spyOn(supabase.auth, 'verifyOtp').mockResolvedValue({
      data: { session: {}, user: {} },
      error: null,
    } as never)
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: {} },
      error: null,
    } as never)

    const primera = montar(`/activar?token_hash=${CODIGO}&type=invite`)
    expect(await screen.findByRole('button', { name: 'Activar cuenta' })).toBeInTheDocument()
    primera.unmount()

    montar('/activar')
    expect(await screen.findByRole('button', { name: 'Activar cuenta' })).toBeInTheDocument()
  })

  describe('al guardar la contraseña', () => {
    function enlaceValido() {
      vi.spyOn(supabase.auth, 'verifyOtp').mockResolvedValue({
        data: { session: {}, user: {} },
        error: null,
      } as never)
      vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
        data: { session: {} },
        error: null,
      } as never)
    }
    async function escribirYEnviar() {
      await userEvent.type(await screen.findByLabelText('Contraseña nueva'), 'clave1234segura')
      await userEvent.type(screen.getByLabelText('Repite la contraseña'), 'clave1234segura')
      await userEvent.click(screen.getByRole('button', { name: 'Activar cuenta' }))
    }

    test('si se guardó y falla el ingreso, dice que la contraseña ya sirve, también al recargar', async () => {
      enlaceValido()
      vi.spyOn(supabase.auth, 'updateUser').mockResolvedValue({
        data: { user: {} },
        error: null,
      } as never)
      const completar = vi.fn().mockRejectedValue(new Error('Sin conexión'))

      const primera = montar(`/activar?token_hash=${CODIGO}&type=invite`, completar)
      await escribirYEnviar()

      expect(await screen.findByText(MENSAJE_CONTRASENA_GUARDADA)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Ir a ingresar' })).toBeInTheDocument()
      expect(screen.queryByText(/Solicita un enlace nuevo/)).toBeNull()
      primera.unmount()

      // Al recargar, el formulario ya no aparece (el enlace se gastó), pero el aviso sí.
      montar('/activar')
      expect(await screen.findByText(MENSAJE_CONTRASENA_GUARDADA)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Activar cuenta' })).toBeNull()
    })

    test('si guardar falla sin que el enlace haya vencido, no pide un enlace nuevo', async () => {
      enlaceValido()
      vi.spyOn(supabase.auth, 'updateUser').mockResolvedValue({
        data: { user: null },
        error: { code: 'unexpected_failure' },
      } as never)

      montar(`/activar?token_hash=${CODIGO}&type=invite`)
      await escribirYEnviar()

      expect(await screen.findByText(/Revisa tu conexión e inténtalo de nuevo/)).toBeInTheDocument()
      expect(screen.queryByText(/Solicita un enlace nuevo/)).toBeNull()
      expect(screen.getByRole('button', { name: 'Activar cuenta' })).toBeInTheDocument()
    })

    test('si la sesión del enlace ya no existe, pide un enlace nuevo', async () => {
      enlaceValido()
      vi.spyOn(supabase.auth, 'updateUser').mockResolvedValue({
        data: { user: null },
        error: { code: 'session_not_found' },
      } as never)

      montar(`/activar?token_hash=${CODIGO}&type=invite`)
      await escribirYEnviar()

      expect(
        await screen.findByText('No se pudo guardar la contraseña. Solicita un enlace nuevo.'),
      ).toBeInTheDocument()
    })
  })
})
