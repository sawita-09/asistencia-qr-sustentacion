import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../auth/contexto'
import { ADMIN } from '../features/organizacion/pruebas'
import type { RolPersonal } from '../types/acceso'
import { LayoutAutenticado } from './LayoutAutenticado'
import { InicioConfiguracion, LayoutConfiguracion } from './LayoutConfiguracion'

function como(roles: RolPersonal[], ruta: string) {
  const valor: ValorSesion = {
    sesion: { estado: 'autenticado', cuenta: { ...ADMIN, roles } },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route element={<LayoutAutenticado />}>
            <Route element={<LayoutConfiguracion />}>
              <Route path="/configuracion" element={<InicioConfiguracion />} />
              <Route path="/organizacion/:seccion" element={<p>Página de la sección</p>} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

const secciones = () =>
  within(screen.getByRole('navigation', { name: 'Configuración' }))
    .getAllByRole('link')
    .map((enlace) => enlace.querySelector('span > span')?.textContent)

describe('LayoutConfiguracion', () => {
  test('el administrador ve las seis secciones y empieza por Institución', () => {
    como(['ADMIN'], '/configuracion')

    expect(secciones()).toEqual([
      'Institución',
      'Años y aulas',
      'Calendario escolar',
      'Horarios',
      'Bloqueos y habilitaciones',
      'Tareas automáticas',
    ])
    const submenu = within(screen.getByRole('navigation', { name: 'Configuración' }))
    expect(submenu.getByRole('link', { name: /Institución/ })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByText('Página de la sección')).toBeInTheDocument()
  })

  test('el auxiliar ve calendario, horarios, bloqueos y tareas, y empieza por el calendario', () => {
    como(['AUXILIAR'], '/configuracion')

    expect(secciones()).toEqual([
      'Calendario escolar',
      'Horarios',
      'Bloqueos y habilitaciones',
      'Tareas automáticas',
    ])
    const submenu = within(screen.getByRole('navigation', { name: 'Configuración' }))
    expect(submenu.getByRole('link', { name: /Calendario escolar/ })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  test('en una sección, «Configuración» queda marcada en el menú principal', () => {
    como(['ADMIN'], '/organizacion/horarios')

    const principal = within(screen.getByRole('navigation', { name: 'Principal' }))
    expect(principal.getByRole('link', { name: 'Configuración' })).toHaveClass('bg-primario')
    // «Estudiantes» está en un submenú plegado: sigue en el documento, oculto.
    expect(principal.getByRole('link', { name: 'Estudiantes', hidden: true })).not.toHaveClass(
      'bg-primario',
    )
  })
})
