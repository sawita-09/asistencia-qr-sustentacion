import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, test } from 'vitest'

import { AyudaFamiliasPage } from './AyudaFamiliasPage'

function mostrar(ruta: string) {
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <Routes>
        <Route path="/ayuda/familias" element={<AyudaFamiliasPage />} />
        <Route path="/ayuda/familias/:id" element={<AyudaFamiliasPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AyudaFamiliasPage (RF-AYU-02, sin sesión)', () => {
  test('lista solo los capítulos públicos', () => {
    mostrar('/ayuda/familias')

    expect(screen.getByRole('heading', { level: 1, name: /familias/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Crear la cuenta de familia' })).toHaveAttribute(
      'href',
      '/ayuda/familias/registro-familia',
    )
    expect(screen.getByRole('link', { name: 'Avisos en el celular' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Escáner QR' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Inicio' })).toBeNull()
    expect(screen.getByRole('link', { name: /ingresar/i })).toHaveAttribute('href', '/ingresar')
  })

  test('muestra un capítulo público y vuelve a la lista', () => {
    mostrar('/ayuda/familias/registro-familia')

    expect(
      screen.getByRole('heading', { level: 1, name: 'Crear la cuenta de familia' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Agregar estudiante/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /volver/i })).toHaveAttribute('href', '/ayuda/familias')
  })

  test('un capítulo que no es público no se muestra sin sesión', () => {
    mostrar('/ayuda/familias/escaner')

    expect(screen.queryByRole('heading', { name: 'Escáner QR' })).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent(/no encontramos/i)
  })
})
