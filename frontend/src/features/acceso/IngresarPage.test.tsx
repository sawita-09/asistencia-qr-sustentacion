import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../../auth/contexto'
import { IngresarPage } from './IngresarPage'

function renderizar(cambios: Partial<ValorSesion> = {}) {
  const valor: ValorSesion = {
    sesion: { estado: 'anonimo', aviso: null },
    ingresar: vi.fn(async () => {}),
    completarIngreso: vi.fn(async () => {}),
    cerrarSesion: vi.fn(async () => {}),
    reintentar: vi.fn(),
    ...cambios,
  }
  render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={['/ingresar']}>
        <Routes>
          <Route path="/ingresar" element={<IngresarPage />} />
          <Route path="/" element={<p>Inicio de prueba</p>} />
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
  return valor
}

describe('IngresarPage', () => {
  test('pide correo y contraseña antes de enviar', async () => {
    const valor = renderizar()

    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Ingresa tu correo y tu contraseña.')
    expect(valor.ingresar).not.toHaveBeenCalled()
  })

  test('muestra el error público y limpia la contraseña', async () => {
    renderizar({
      ingresar: vi.fn(async () => {
        throw new Error('Correo o contraseña incorrectos.')
      }),
    })

    await userEvent.type(screen.getByLabelText('Correo electrónico'), 'auxiliar@prueba.pe')
    await userEvent.type(screen.getByLabelText('Contraseña'), 'clave-incorrecta')
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Correo o contraseña incorrectos.')
    expect(screen.getByLabelText('Contraseña')).toHaveValue('')
  })

  test('al ingresar correctamente va al inicio', async () => {
    const valor = renderizar()

    await userEvent.type(screen.getByLabelText('Correo electrónico'), 'auxiliar@prueba.pe')
    await userEvent.type(screen.getByLabelText('Contraseña'), 'Clave2026')
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))

    expect(await screen.findByText('Inicio de prueba')).toBeInTheDocument()
    expect(valor.ingresar).toHaveBeenCalledWith('auxiliar@prueba.pe', 'Clave2026')
  })

  test('muestra el aviso de una sesión terminada por el servidor', () => {
    renderizar({
      sesion: {
        estado: 'anonimo',
        aviso: 'La sesión venció por inactividad. Inicia sesión nuevamente.',
      },
    })

    expect(screen.getByRole('status')).toHaveTextContent('venció por inactividad')
  })
})
