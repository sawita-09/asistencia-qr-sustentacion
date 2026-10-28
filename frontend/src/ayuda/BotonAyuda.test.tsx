import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, test } from 'vitest'

import { BotonAyuda } from './BotonAyuda'

function mostrar(ruta: string, base: '/ayuda' | '/familia/ayuda' = '/ayuda') {
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <Routes>
        <Route path="*" element={<BotonAyuda base={base} />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('BotonAyuda («?» de cada pantalla, RF-AYU-01)', () => {
  test('abre el capítulo de la pantalla actual sin salir de ella', async () => {
    mostrar('/organizacion/horarios')

    await userEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }))

    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getByRole('heading', { name: 'Horarios' })).toBeInTheDocument()
    expect(within(dialogo).getAllByText(/tolerancia/i).length).toBeGreaterThan(0)
    expect(within(dialogo).getByRole('link', { name: /página de ayuda/i })).toHaveAttribute(
      'href',
      '/ayuda/horarios',
    )

    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('resuelve rutas con parámetros', async () => {
    mostrar('/estudiantes/abc-123')

    await userEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }))

    expect(
      within(screen.getByRole('dialog')).getByRole('heading', { name: 'Ficha del estudiante' }),
    ).toBeInTheDocument()
  })

  test('en una pantalla sin capítulo lleva al índice de la ayuda', () => {
    mostrar('/ayuda')

    expect(screen.queryByRole('button', { name: 'Ayuda de esta pantalla' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Ayuda' })).toHaveAttribute('href', '/ayuda')
  })

  test('en la cuenta de familia enlaza a su propia página de ayuda', async () => {
    mostrar('/familia', '/familia/ayuda')

    await userEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }))

    expect(
      within(screen.getByRole('dialog')).getByRole('link', { name: /página de ayuda/i }),
    ).toHaveAttribute('href', '/familia/ayuda/mi-familia')
  })
})
