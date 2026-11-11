import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, test } from 'vitest'

import { ListaOFicha, Redirigir } from './redirecciones'

function en(ruta: string) {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <Routes>
        <Route
          path="/asistencia/justificaciones"
          element={
            <ListaOFicha>
              <p>Lista</p>
            </ListaOFicha>
          }
        />
        <Route
          path="/asistencia/justificaciones/lista"
          element={<Redirigir a="/asistencia/justificaciones" />}
        />
        <Route path="/estudiantes/:id" element={<p>Ficha</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Justificaciones y Suspensiones abren su lista (W15)', () => {
  test('sin estudiante, la lista', () => {
    en('/asistencia/justificaciones')
    expect(screen.getByText('Lista')).toBeInTheDocument()
  })

  test('con «?estudiante=», la ficha (allí se registra y se anula)', () => {
    en('/asistencia/justificaciones?estudiante=e-9')
    expect(screen.getByText('Ficha')).toBeInTheDocument()
  })

  test('la dirección antigua de la lista sigue llevando a la lista', () => {
    en('/asistencia/justificaciones/lista')
    expect(screen.getByText('Lista')).toBeInTheDocument()
  })
})
