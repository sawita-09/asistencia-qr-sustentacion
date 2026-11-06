import { screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { Route, Routes } from 'react-router'

import type { CuentaActual } from '../../types/acceso'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { LayoutFamilia } from './LayoutFamilia'

const FAMILIA: CuentaActual = { ...ADMIN, tipo: 'FAMILIA', roles: [], apoderado: true }

function renderizar(cuenta: CuentaActual) {
  renderizarAutenticado(
    <Routes>
      <Route element={<LayoutFamilia />}>
        <Route path="/familia" element={<p>Contenido</p>} />
      </Route>
    </Routes>,
    cuenta,
    '/familia',
  )
}

describe('LayoutFamilia', () => {
  test('el pie dice el plazo real de la cuenta de familia: 7 días (N-143, N-167; W6)', () => {
    renderizar({ ...FAMILIA, inactividad_segundos: 7 * 24 * 3600 })
    expect(screen.getByRole('contentinfo')).toHaveTextContent(
      'la sesión se cierra tras 7 días sin actividad',
    )
  })

  test('si el servidor no informa el plazo, dice una hora', () => {
    renderizar(FAMILIA)
    expect(screen.getByRole('contentinfo')).toHaveTextContent(
      'la sesión se cierra tras una hora sin actividad',
    )
  })
})
