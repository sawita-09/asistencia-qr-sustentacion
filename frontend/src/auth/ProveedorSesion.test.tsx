import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { supabase } from '../lib/supabase'
import { servicioSesion } from '../services/sesion'
import { ADMIN } from '../features/organizacion/pruebas'
import { MENSAJE_SESION_CERRADA, useSesion } from './contexto'
import { ProveedorSesion } from './ProveedorSesion'

type Oyente = (evento: string) => void

// Con un vencimiento pasado (como el de ADMIN), el reloj de inactividad cerraría la
// sesión apenas monta el proveedor y la prueba dependería de la velocidad del equipo.
function cuentaVigente() {
  return { ...ADMIN, sesion_vence_en: new Date(Date.now() + 60 * 60_000).toISOString() }
}

function Estado() {
  const { sesion, cerrarSesion } = useSesion()
  return (
    <div>
      <p>estado: {sesion.estado}</p>
      {sesion.estado === 'anonimo' && sesion.aviso ? <p>{sesion.aviso.texto}</p> : null}
      <button onClick={() => void cerrarSesion()}>cerrar</button>
    </div>
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ProveedorSesion: cerrar sesión', () => {
  test('el aviso de sesión cerrada se ve aunque Auth anuncie SIGNED_OUT antes de redibujar', async () => {
    let oyente: Oyente = () => {}
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockImplementation(((cb: Oyente) => {
      oyente = cb
      return { data: { subscription: { unsubscribe: () => {} } } }
    }) as never)
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'token-ficticio' } },
      error: null,
    } as never)
    vi.spyOn(servicioSesion, 'yo').mockResolvedValue(cuentaVigente())
    vi.spyOn(servicioSesion, 'cerrar').mockResolvedValue(undefined)
    // Como en una máquina lenta: el evento llega dentro de signOut, antes del siguiente render.
    vi.spyOn(supabase.auth, 'signOut').mockImplementation((async () => {
      oyente('SIGNED_OUT')
      return { error: null }
    }) as never)

    render(
      <ProveedorSesion>
        <Estado />
      </ProveedorSesion>,
    )
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()

    await act(async () => {
      screen.getByRole('button', { name: 'cerrar' }).click()
    })

    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
    expect(screen.getByText(MENSAJE_SESION_CERRADA)).toBeInTheDocument()
  })

  test('si la sesión se cierra en otra pestaña, esta vuelve al ingreso', async () => {
    let oyente: Oyente = () => {}
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockImplementation(((cb: Oyente) => {
      oyente = cb
      return { data: { subscription: { unsubscribe: () => {} } } }
    }) as never)
    vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
      data: { session: { access_token: 'token-ficticio' } },
      error: null,
    } as never)
    vi.spyOn(servicioSesion, 'yo').mockResolvedValue(cuentaVigente())

    render(
      <ProveedorSesion>
        <Estado />
      </ProveedorSesion>,
    )
    expect(await screen.findByText('estado: autenticado')).toBeInTheDocument()

    act(() => oyente('SIGNED_OUT'))

    expect(await screen.findByText('estado: anonimo')).toBeInTheDocument()
  })
})
