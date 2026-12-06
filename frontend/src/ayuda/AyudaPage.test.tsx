import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../auth/contexto'
import { ADMIN } from '../features/organizacion/pruebas'
import type { CuentaActual } from '../types/acceso'
import { AyudaPage } from './AyudaPage'

function mostrar(ruta: string, cuenta: Partial<CuentaActual>) {
  const valor: ValorSesion = {
    sesion: { estado: 'autenticado', cuenta: { ...ADMIN, ...cuenta } },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/" element={<p>Inicio de prueba</p>} />
          <Route path="/ayuda" element={<AyudaPage base="/ayuda" />} />
          <Route path="/ayuda/:id" element={<AyudaPage base="/ayuda" />} />
          <Route path="/familia/ayuda" element={<AyudaPage base="/familia/ayuda" />} />
          <Route path="/familia/ayuda/:id" element={<AyudaPage base="/familia/ayuda" />} />
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

describe('AyudaPage (RF-AYU-01)', () => {
  test('el índice agrupa los capítulos como el menú y los filtra por rol', () => {
    mostrar('/ayuda', { roles: ['DOCENTE'] })

    expect(screen.getByRole('heading', { level: 1, name: 'Ayuda' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Asistencia' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Asistencia del día' })).toHaveAttribute(
      'href',
      '/ayuda/relacion-diaria',
    )
    expect(screen.queryByRole('link', { name: 'Escáner QR' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Configuración' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Familia' })).toBeNull()
  })

  test('el administrador ve todos los grupos del personal y, si es apoderado, Familia', () => {
    mostrar('/ayuda', { roles: ['ADMIN'], apoderado: true })

    for (const grupo of [
      'Primeros pasos',
      'Asistencia',
      'Reportes',
      'Estudiantes y personal',
      'Configuración',
      'Familia',
    ]) {
      expect(screen.getByRole('heading', { name: grupo })).toBeInTheDocument()
    }
    const familia = screen.getByRole('heading', { name: 'Familia' }).closest('section')!
    expect(within(familia).getByRole('link', { name: 'Mi familia' })).toHaveAttribute(
      'href',
      '/ayuda/mi-familia',
    )
  })

  test('«Ver el recorrido otra vez» olvida los vistos y vuelve a Inicio (N-188)', async () => {
    localStorage.setItem('ayuda-recorrido-AUXILIAR', '1')
    mostrar('/ayuda', { roles: ['AUXILIAR'] })

    await userEvent.click(screen.getByRole('button', { name: 'Ver el recorrido otra vez' }))

    expect(localStorage.getItem('ayuda-recorrido-AUXILIAR')).toBeNull()
    expect(screen.getByText('Inicio de prueba')).toBeInTheDocument()
  })

  test('enlaza el manual completo para imprimir (N-189)', () => {
    mostrar('/ayuda', { roles: ['AUXILIAR'] })
    expect(screen.getByRole('link', { name: /manual completo/i })).toHaveAttribute(
      'href',
      '/ayuda/manual',
    )
  })

  test('un capítulo muestra su contenido y vuelve al índice', () => {
    mostrar('/ayuda/horarios', { roles: ['AUXILIAR'] })

    expect(screen.getByRole('heading', { level: 1, name: 'Horarios' })).toBeInTheDocument()
    expect(screen.getAllByText(/tolerancia/i).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: /volver al índice/i })).toHaveAttribute(
      'href',
      '/ayuda',
    )
  })

  test('un capítulo que no existe avisa y ofrece el índice', () => {
    mostrar('/ayuda/no-existe', { roles: ['AUXILIAR'] })

    expect(screen.getByRole('alert')).toHaveTextContent(/no encontramos/i)
    expect(screen.getByRole('link', { name: /índice/i })).toHaveAttribute('href', '/ayuda')
  })

  test('la cuenta de familia solo ve sus capítulos, con sus propias direcciones', () => {
    mostrar('/familia/ayuda', { tipo: 'FAMILIA', roles: [], apoderado: true })

    expect(screen.getByRole('link', { name: 'Mi familia' })).toHaveAttribute(
      'href',
      '/familia/ayuda/mi-familia',
    )
    expect(screen.getByRole('link', { name: 'Avisos en el celular' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Inicio' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Asistencia' })).toBeNull()
  })
})
