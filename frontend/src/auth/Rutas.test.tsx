import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, test, vi } from 'vitest'

import { ADMIN } from '../features/organizacion/pruebas'
import { ContextoSesion, useCuenta, type ValorSesion } from './contexto'
import { RutaProtegida, RutaSoloPublica } from './Rutas'

function Escaner() {
  return <p>Escáner de {useCuenta().nombres}</p>
}

/** Las mismas capas que App.tsx: tipo de cuenta y, dentro, roles. */
function montarSinConexion(ruta: string) {
  const reintentar = vi.fn()
  const valor: ValorSesion = {
    sesion: { estado: 'sin_conexion', cuenta: { ...ADMIN, roles: ['AUXILIAR'] } },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar,
  }
  render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route element={<RutaSoloPublica />}>
            <Route path="/ingresar" element={<p>Ingreso</p>} />
          </Route>
          <Route element={<RutaProtegida tipo="PERSONAL" />}>
            <Route index element={<p>Inicio</p>} />
            <Route element={<RutaProtegida roles={['ADMIN', 'AUXILIAR']} />}>
              <Route path="/asistencia/escaner" element={<Escaner />} />
              <Route path="/asistencia/manual" element={<p>Registro manual</p>} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
  return { reintentar }
}

describe('rutas en modo sin conexión (N-199)', () => {
  test('el escáner abre con la cuenta conocida', () => {
    montarSinConexion('/asistencia/escaner')
    expect(screen.getByText('Escáner de María')).toBeInTheDocument()
  })

  test.each(['/', '/asistencia/manual'])(
    '%s dice «Necesita conexión» y ofrece el escáner',
    async (ruta) => {
      const { reintentar } = montarSinConexion(ruta)
      expect(screen.getByRole('heading', { name: 'Necesita conexión' })).toBeInTheDocument()
      expect(screen.queryByText('Registro manual')).toBeNull()
      expect(screen.queryByText('Inicio')).toBeNull()
      expect(screen.getByRole('link', { name: 'Ir al escáner' })).toHaveAttribute(
        'href',
        '/asistencia/escaner',
      )
      await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      expect(reintentar).toHaveBeenCalledOnce()
    },
  )

  test('el ingreso no se ofrece: la sesión del equipo sigue abierta', () => {
    montarSinConexion('/ingresar')
    expect(screen.queryByText('Ingreso')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Necesita conexión' })).toBeInTheDocument()
  })
})
