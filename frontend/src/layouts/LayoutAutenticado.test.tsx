import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../auth/contexto'
import type { RolPersonal } from '../types/acceso'
import { ADMIN } from '../features/organizacion/pruebas'
import { LayoutAutenticado } from './LayoutAutenticado'

function como(roles: RolPersonal[]) {
  const valor: ValorSesion = {
    sesion: { estado: 'autenticado', cuenta: { ...ADMIN, roles } },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={['/estudiantes']}>
        <Routes>
          <Route element={<LayoutAutenticado />}>
            <Route path="*" element={<p>Contenido</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

const enlaces = () =>
  within(screen.getByRole('navigation', { name: 'Principal' }))
    .getAllByRole('link')
    .map((enlace) => enlace.textContent)

describe('LayoutAutenticado', () => {
  test('el administrador ve todos los grupos del menú', () => {
    como(['ADMIN'])

    expect(enlaces()).toEqual([
      'Inicio',
      'Escáner',
      'Registro manual',
      'Cierre del día',
      'Cierre mensual',
      'Corrección del día',
      'Justificaciones',
      'Suspensiones',
      'Casos en revisión',
      'Relación diaria',
      'Reporte mensual',
      'Estadísticas',
      'Actividad',
      'Auditoría',
      'Estudiantes',
      'Carnets QR',
      'Personal',
      'Asignación docente',
      'Años y aulas',
      'Calendario escolar',
      'Horarios',
      'Bloqueos y habilitaciones',
      'Institución',
    ])
    expect(screen.getByText('Organización escolar')).toBeInTheDocument()
  })

  test('el docente solo ve lo suyo y no aparecen grupos vacíos', () => {
    como(['DOCENTE'])

    // Estadísticas: el tutor ve las de sus tutorías (Base §5).
    expect(enlaces()).toEqual([
      'Inicio',
      'Relación diaria',
      'Estadísticas',
      'Estudiantes',
      'Carnets QR',
    ])
    expect(screen.queryByText('Organización escolar')).toBeNull()
    expect(screen.queryByText('Configuración')).toBeNull()
  })

  test('marca la sección actual y muestra al operador con su rol', () => {
    como(['AUXILIAR'])

    expect(screen.getByRole('link', { name: 'Estudiantes' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByText('MG')).toBeInTheDocument()
    expect(screen.getByText('Auxiliar')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Cerrar sesión \/ cambiar operador/ }),
    ).toBeInTheDocument()
  })

  test('los avisos y el operador están en la barra superior, no en el menú', () => {
    como(['AUXILIAR'])

    const barra = within(screen.getByRole('banner'))
    expect(barra.getByRole('link', { name: /Avisos/ })).toHaveAttribute('href', '/avisos')
    expect(barra.getByText('MG')).toBeInTheDocument()
    expect(enlaces()).not.toContain('Avisos')
  })

  test('en el celular el menú se abre y se cierra con Esc', async () => {
    const usuario = userEvent.setup()
    como(['ADMIN'])
    const abrir = screen.getByRole('button', { name: 'Abrir menú' })

    await usuario.click(abrir)
    expect(abrir).toHaveAttribute('aria-expanded', 'true')
    await usuario.keyboard('{Escape}')
    expect(abrir).toHaveAttribute('aria-expanded', 'false')
  })
})
