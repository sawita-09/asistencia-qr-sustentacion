import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Link, MemoryRouter, Outlet, Route, Routes } from 'react-router'

import { LimiteError } from './LimiteError'

let romper = true

function PantallaQueFalla() {
  if (romper) throw new Error('fallo de prueba')
  return <p>Pantalla dibujada</p>
}

function Marco() {
  return (
    <div>
      <nav>
        <Link to="/otra">Ir a otra</Link>
      </nav>
      <LimiteError inicio="/">
        <Outlet />
      </LimiteError>
    </div>
  )
}

function montar(inicial = '/falla') {
  return render(
    <MemoryRouter initialEntries={[inicial]}>
      <Routes>
        <Route element={<Marco />}>
          <Route path="/" element={<p>Inicio</p>} />
          <Route path="/falla" element={<PantallaQueFalla />} />
          <Route path="/otra" element={<p>Otra pantalla</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('Error al dibujar una pantalla (12-12-2026)', () => {
  beforeEach(() => {
    romper = true
    // React y el límite escriben el error en la consola: se silencia en la prueba.
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('muestra el mensaje y el menú sigue a la vista (no queda en blanco)', () => {
    montar()
    expect(screen.getByText('Algo salió mal al mostrar esta pantalla.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir a otra' })).toBeInTheDocument()
  })

  test('«Volver a intentar» vuelve a dibujar la pantalla', async () => {
    montar()
    romper = false
    await userEvent.click(screen.getByRole('button', { name: 'Volver a intentar' }))
    expect(screen.getByText('Pantalla dibujada')).toBeInTheDocument()
  })

  test('«Ir a Inicio» lleva a Inicio', async () => {
    montar()
    await userEvent.click(screen.getByRole('button', { name: 'Ir a Inicio' }))
    expect(screen.getByText('Inicio')).toBeInTheDocument()
    expect(screen.queryByText('Algo salió mal al mostrar esta pantalla.')).toBeNull()
  })

  test('al cambiar de pantalla desde el menú, el mensaje desaparece', async () => {
    montar()
    await userEvent.click(screen.getByRole('link', { name: 'Ir a otra' }))
    expect(screen.getByText('Otra pantalla')).toBeInTheDocument()
    expect(screen.queryByText('Algo salió mal al mostrar esta pantalla.')).toBeNull()
  })
})
